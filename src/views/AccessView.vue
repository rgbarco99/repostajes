<script setup lang="ts">
/* Password, first-time setup and recovery. */
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import { APP_REPO, DATA_REPO, MIN_PASSWORD_LENGTH } from '../config'
import { session } from '../lib/session'
import { Liquid } from '../motion/liquid'

const TOKEN_URL = `https://github.com/settings/personal-access-tokens/new?name=${APP_REPO}&description=App%20de%20repostajes&expires_in=365&contents=write`

const sMode = ref<'login' | 'recover'>('login')
const oForm = reactive({ password: '', repeat: '', token: '', expires: '', code: '', remember: true, show: false })
const bBusy = ref(false)
const sError = ref('')
const oCode = ref<{ sCode: string; fnEnter: () => Promise<void> } | null>(null)
const bCodeKept = ref(false)
const sCopied = ref('')
const oCard = ref<HTMLElement>()

const bSetup = computed(() => session.sState.value === 'setup')
const sInputType = computed(() => (oForm.show ? 'text' : 'password'))

const oCanvas = ref<HTMLCanvasElement>()
let oLiquid: Liquid | null = null
onMounted(() => {
  oLiquid = new Liquid({ canvas: oCanvas.value!, wetLayer: document.createElement('div'), insets: () => ({ top: 0, bottom: 0 }) })
  oLiquid.setLevel(matchMedia('(min-width: 720px)').matches ? 0.42 : 0.88)
})
onBeforeUnmount(() => oLiquid?.destroy())
const splash = (oEvent: PointerEvent): void => oLiquid?.push(oEvent.clientX / window.innerWidth, 7, 3)

const fail = (sText: string): void => {
  sError.value = sText
  oLiquid?.slosh(1.1)
  oCard.value?.animate([{ transform: 'none' }, { transform: 'translateX(-9px)' }, { transform: 'translateX(7px)' }, { transform: 'translateX(-4px)' }, { transform: 'none' }], { duration: 330, easing: 'ease-out' })
}
const attempt = async (fnTask: () => Promise<void>): Promise<void> => {
  if (bBusy.value) return
  sError.value = ''
  bBusy.value = true
  try {
    await fnTask()
  } catch (oError) {
    fail(oError instanceof TypeError ? 'Sin conexión con GitHub. Inténtalo otra vez.' : oError instanceof Error ? oError.message : String(oError))
  } finally {
    bBusy.value = false
  }
}
const passwordProblem = (): string => {
  if (oForm.password.length < MIN_PASSWORD_LENGTH) return `La contraseña necesita ${MIN_PASSWORD_LENGTH} caracteres o más.`
  return oForm.password === oForm.repeat ? '' : 'Las dos contraseñas no son iguales.'
}

const submitLogin = () =>
  attempt(async () => {
    if (!(await session.login(oForm.password, oForm.remember))) {
      oForm.password = ''
      fail('Esa no es la contraseña.')
    }
  })
const submitSetup = () =>
  attempt(async () => {
    const sProblem = passwordProblem()
    if (sProblem) return fail(sProblem)
    const sToken = oForm.token.trim()
    if (!/^(github_pat_|ghp_)/.test(sToken)) return fail('El token empieza por github_pat_. Cópialo entero.')
    oCode.value = await session.setup(oForm.password, sToken, oForm.expires || null)
  })
const submitRecover = () =>
  attempt(async () => {
    const sProblem = passwordProblem()
    if (sProblem) return fail(sProblem)
    if (!(await session.changePassword({ code: oForm.code }, oForm.password))) fail('Ese código no abre estos datos. Revisa que esté completo.')
  })

const copyCode = async (): Promise<void> => {
  await navigator.clipboard.writeText(oCode.value!.sCode)
  sCopied.value = 'Copiado'
}
const downloadCode = (): void => {
  const sUrl = URL.createObjectURL(new Blob([`Repostajes, código de recuperación\n\n${oCode.value!.sCode}\n\nSirve para entrar y poner otra contraseña si olvidas la tuya.\nGuárdalo donde solo lo veas tú.\n`], { type: 'text/plain' }))
  Object.assign(document.createElement('a'), { href: sUrl, download: 'repostajes-codigo-recuperacion.txt' }).click()
  setTimeout(() => URL.revokeObjectURL(sUrl), 2000)
  sCopied.value = 'Descargado'
}
</script>

<template>
  <main class="access" @pointerdown.self="splash">
    <canvas ref="oCanvas" class="access-fuel" aria-hidden="true"></canvas>
    <div ref="oCard" class="access-card">
      <h1 class="wide">Repostajes</h1>

      <!-- The recovery code is shown once -->
      <template v-if="oCode">
        <p>Este código abre tus datos si olvidas la contraseña. Solo lo vas a ver ahora, y sin él ni sin contraseña no hay forma de recuperarlos.</p>
        <p class="access-code" translate="no">{{ oCode.sCode }}</p>
        <div class="access-row">
          <button type="button" class="button button--line" @click="copyCode"><AppIcon name="copy" :size="20" />Copiar</button>
          <button type="button" class="button button--line" @click="downloadCode"><AppIcon name="download" :size="20" />Descargar</button>
          <span role="status" class="hint">{{ sCopied }}</span>
        </div>
        <label class="check"><input v-model="bCodeKept" type="checkbox" /><span>Lo he guardado en un sitio seguro</span></label>
        <button type="button" class="button button--fuel" :disabled="!bCodeKept" @click="oCode.fnEnter()">Entrar</button>
      </template>

      <!-- First run -->
      <form v-else-if="bSetup" @submit.prevent="submitSetup">
        <p>Primera vez. Elige una contraseña y dale a la app una llave de GitHub para guardar los datos, cifrados, en tu repositorio privado.</p>
        <label class="field"><span>Contraseña, {{ MIN_PASSWORD_LENGTH }} caracteres o más</span><input v-model="oForm.password" class="input" :type="sInputType" autocomplete="new-password" /></label>
        <label class="field"><span>Repítela</span><input v-model="oForm.repeat" class="input" :type="sInputType" autocomplete="new-password" /></label>
        <div class="access-steps">
          <p><a :href="TOKEN_URL" target="_blank" rel="noopener">Crea el token en GitHub</a> con estos dos ajustes:</p>
          <ol>
            <li><b>Repository access:</b> Only select repositories, y marca <code>{{ APP_REPO }}</code> y <code>{{ DATA_REPO }}</code>.</li>
            <li><b>Permissions:</b> Contents en Read and write.</li>
          </ol>
        </div>
        <label class="field"><span>Token</span><input v-model="oForm.token" class="input" type="password" placeholder="github_pat_…" autocomplete="off" /></label>
        <label class="field"><span>Caduca el (opcional, para avisarte antes)</span><input v-model="oForm.expires" class="input" type="date" /></label>
        <label class="check"><input v-model="oForm.show" type="checkbox" /><span>Ver la contraseña</span></label>
        <p v-if="sError" class="access-error" role="alert">{{ sError }}</p>
        <button type="submit" class="button button--fuel" :disabled="bBusy">{{ bBusy ? 'Comprobando el token…' : 'Empezar' }}</button>
      </form>

      <!-- Forgotten password -->
      <form v-else-if="sMode === 'recover'" @submit.prevent="submitRecover">
        <p>Escribe el código que guardaste el primer día y elige otra contraseña.</p>
        <label class="field"><span>Código de recuperación</span><textarea v-model="oForm.code" class="input" rows="2" autocapitalize="characters" autocomplete="off" spellcheck="false"></textarea></label>
        <label class="field"><span>Contraseña nueva, {{ MIN_PASSWORD_LENGTH }} caracteres o más</span><input v-model="oForm.password" class="input" :type="sInputType" autocomplete="new-password" /></label>
        <label class="field"><span>Repítela</span><input v-model="oForm.repeat" class="input" :type="sInputType" autocomplete="new-password" /></label>
        <p v-if="sError" class="access-error" role="alert">{{ sError }}</p>
        <button type="submit" class="button button--fuel" :disabled="bBusy">{{ bBusy ? 'Abriendo…' : 'Cambiar contraseña y entrar' }}</button>
        <button type="button" class="button button--plain" @click="sMode = 'login'">Volver</button>
      </form>

      <!-- Every other day -->
      <form v-else @submit.prevent="submitLogin">
        <label class="field"><span>Contraseña</span><input v-model="oForm.password" class="input" type="password" autocomplete="current-password" autofocus /></label>
        <label class="check"><input v-model="oForm.remember" type="checkbox" /><span>Recordar en este dispositivo</span></label>
        <p v-if="sError" class="access-error" role="alert">{{ sError }}</p>
        <button type="submit" class="button button--fuel" :disabled="bBusy || !oForm.password">{{ bBusy ? 'Abriendo…' : 'Entrar' }}</button>
        <button type="button" class="button button--plain" @click="((sMode = 'recover'), (sError = ''), (oForm.password = ''))">He olvidado la contraseña</button>
      </form>

      <button v-if="!oCode" type="button" class="access-demo" @click="session.enterDemo()">Probar con datos de ejemplo</button>
    </div>
  </main>
</template>

<style scoped>
.access { position: relative; min-height: 100svh; display: grid; align-items: end; background: var(--field); padding-top: 18svh; }
.access-fuel { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.access-card { position: relative; background: var(--paper); border-radius: 26px 26px 0 0; padding: 30px var(--edge) calc(26px + env(safe-area-inset-bottom)); display: grid; gap: 18px; }
form { display: grid; gap: 18px; }
h1 { font-size: 2rem; line-height: 1.1; }
.check { display: flex; align-items: center; gap: 12px; min-height: 32px; }
.check input { width: 22px; height: 22px; margin: 0; accent-color: var(--cheap); }
.access .button--fuel { min-height: 54px; }
.access-error { color: var(--dear); font-weight: 560; }
.access-steps { font-size: 0.9375rem; padding-left: 16px; border-left: 3px solid var(--fuel); }
.access-steps a { font-weight: 640; }
.access-steps ol { margin: 6px 0 0; padding-left: 20px; }
code { font: inherit; font-weight: 640; }
.access-code { font-size: 1.25rem; font-weight: 640; font-stretch: 112%; line-height: 1.5; padding: 14px 16px; border-radius: 14px; background: var(--field); color: var(--field-ink); overflow-wrap: anywhere; user-select: all; }
.access-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.access-demo { justify-self: center; min-height: 40px; color: var(--ink-soft); font-size: 0.9375rem; text-decoration: underline; text-underline-offset: 4px; }
@media (min-width: 720px) {
  .access { place-items: center; padding: 40px 20px; }
  .access-card { width: 460px; border-radius: 26px; padding: 36px; }
}
</style>
