<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import SegmentedControl from './SegmentedControl.vue'
import { DATA_REPO, GITHUB_OWNER, MIN_PASSWORD_LENGTH } from '../config'
import { formatNumber, parseTyped, toDayString } from '../domain/format'
import { applyTheme, sTheme, type Theme } from '../lib/theme'
import { session } from '../lib/session'
import { store } from '../lib/store'

const oEmit = defineEmits<{ done: []; notify: [sText: string] }>()
const bDemo = session.sState.value === 'demo'
const oCar = reactive({ name: store.oSettings.value.carName, tank: formatNumber(store.oSettings.value.tankLiters) })
const oAccess = reactive({ current: '', next: '', token: '', expires: '' })
const sOpen = ref<'' | 'password' | 'token' | 'code'>('')
const sCode = ref('')
const sError = ref('')
const bBusy = ref(false)
const oFile = ref<HTMLInputElement>()
const aThemes: { value: Theme; label: string }[] = [{ value: 'auto', label: 'Automático' }, { value: 'light', label: 'Claro' }, { value: 'dark', label: 'Oscuro' }]
const sModelTheme = computed({ get: () => sTheme.value, set: (sValue: Theme) => applyTheme(sValue) })

const saveCar = async (): Promise<void> => {
  const fTank = parseTyped(oCar.tank)
  if (!fTank || fTank < 10 || fTank > 150) return void (sError.value = 'El depósito tiene que estar entre 10 y 150 litros.')
  sError.value = ''
  await store.saveSettings({ carName: oCar.name.trim() || 'Mi coche', tankLiters: fTank })
  oEmit('notify', 'Coche guardado')
}

const download = (sText: string, sName: string, sType: string): void => {
  const sUrl = URL.createObjectURL(new Blob([sText], { type: sType }))
  Object.assign(document.createElement('a'), { href: sUrl, download: sName }).click()
  setTimeout(() => URL.revokeObjectURL(sUrl), 2000)
}
const exportJson = (): void => download(JSON.stringify({ app: 'repostajes', ...store.oDoc.value }, null, 2), `repostajes-${toDayString(new Date())}.json`, 'application/json')
const exportCsv = (): void => {
  const quote = (sText: string): string => (/[;"\n]/.test(sText) ? `"${sText.replace(/"/g, '""')}"` : sText)
  const number = (fValue: number | null): string => (fValue === null ? '' : String(fValue).replace('.', ','))
  const aLines = store.aRefuels.value.map((oItem) =>
    [oItem.date, number(oItem.total), number(oItem.liters), number(oItem.price), number(oItem.odometer), oItem.full ? 'sí' : 'no', quote(oItem.station), number(oItem.tripConsumption), quote(oItem.notes)].join(';'),
  )
  // The mark at the start tells Excel the file is UTF-8
  download(`\ufeffFecha;Total;Litros;Precio;Km;Lleno;Gasolinera;Consumo del coche;Notas\r\n${aLines.join('\r\n')}\r\n`, `repostajes-${toDayString(new Date())}.csv`, 'text/csv')
}
const importFile = async (oEvent: Event): Promise<void> => {
  const oInput = oEvent.target as HTMLInputElement
  const oChosen = oInput.files?.[0]
  oInput.value = ''
  if (!oChosen) return
  try {
    const { iAdded, iSkipped } = await store.importDoc(JSON.parse(await oChosen.text()))
    oEmit('notify', iAdded ? `${iAdded} repostajes importados${iSkipped ? `, ${iSkipped} ya estaban` : ''}` : 'Ya los tenías todos')
    oEmit('done')
  } catch {
    sError.value = 'Ese fichero no es una copia de Repostajes.'
  }
}

const attempt = async (fnTask: () => Promise<string>): Promise<void> => {
  sError.value = ''
  bBusy.value = true
  try {
    const sDone = await fnTask()
    if (!sDone) return
    Object.assign(oAccess, { current: '', next: '', token: '', expires: '' })
    if (sOpen.value !== 'code') sOpen.value = ''
    oEmit('notify', sDone)
  } catch (oError) {
    sError.value = oError instanceof Error ? oError.message : String(oError)
  } finally {
    bBusy.value = false
  }
}
const savePassword = () =>
  attempt(async () => {
    if (oAccess.next.length < MIN_PASSWORD_LENGTH) throw new Error(`La contraseña nueva necesita ${MIN_PASSWORD_LENGTH} caracteres o más.`)
    if (!(await session.changePassword({ password: oAccess.current }, oAccess.next))) throw new Error('La contraseña actual no es correcta.')
    return 'Contraseña cambiada'
  })
const saveToken = () =>
  attempt(async () => {
    await session.replaceToken(oAccess.token.trim(), oAccess.expires || null)
    void store.sync()
    return 'Token cambiado'
  })
const renewCode = () =>
  attempt(async () => {
    const sNew = await session.newCode(oAccess.current)
    if (!sNew) throw new Error('La contraseña no es correcta.')
    sCode.value = sNew
    return 'Código nuevo. El anterior ya no sirve'
  })
const leave = async (): Promise<void> => {
  oEmit('done')
  if (bDemo) {
    session.leaveDemo()
    return
  }
  await session.logout()
}
</script>

<template>
  <div class="settings">
    <form @submit.prevent="saveCar">
      <div class="pair">
        <label class="field"><span>Nombre del coche</span><input v-model="oCar.name" class="input" maxlength="40" /></label>
        <label class="field"><span>Depósito, en litros</span><input v-model="oCar.tank" class="input" inputmode="decimal" /></label>
      </div>
      <button type="submit" class="button button--line">Guardar coche</button>
    </form>

    <div class="block">
      <h3>Aspecto</h3>
      <SegmentedControl v-model="sModelTheme" :options="aThemes" label="Aspecto" small />
    </div>

    <div class="block">
      <h3>Copia de tus datos</h3>
      <div class="row">
        <button type="button" class="button button--line" @click="oFile?.click()"><AppIcon name="upload" :size="20" />Importar</button>
        <button type="button" class="button button--line" @click="exportJson"><AppIcon name="download" :size="20" />Copia</button>
        <button type="button" class="button button--line" @click="exportCsv"><AppIcon name="download" :size="20" />Excel (CSV)</button>
      </div>
      <p class="hint">Los ficheros descargados no van cifrados.</p>
      <input ref="oFile" type="file" accept="application/json,.json" hidden @change="importFile" />
    </div>

    <div v-if="!bDemo" class="block">
      <h3>Acceso</h3>
      <p class="hint">
        Los datos están en <a :href="`https://github.com/${GITHUB_OWNER}/${DATA_REPO}`" target="_blank" rel="noopener">{{ DATA_REPO }}</a>, cifrados con AES-256.
        <template v-if="session.iTokenDaysLeft.value !== null">El token caduca en {{ session.iTokenDaysLeft.value }} días.</template>
      </p>
      <div class="row">
        <button type="button" class="button button--line" :aria-expanded="sOpen === 'password'" @click="sOpen = sOpen === 'password' ? '' : 'password'">Contraseña</button>
        <button type="button" class="button button--line" :aria-expanded="sOpen === 'token'" @click="sOpen = sOpen === 'token' ? '' : 'token'">Token</button>
        <button type="button" class="button button--line" :aria-expanded="sOpen === 'code'" @click="((sOpen = sOpen === 'code' ? '' : 'code'), (sCode = ''))">Código de recuperación</button>
      </div>
      <form v-if="sOpen === 'password'" @submit.prevent="savePassword">
        <label class="field"><span>Contraseña actual</span><input v-model="oAccess.current" class="input" type="password" autocomplete="current-password" /></label>
        <label class="field"><span>Contraseña nueva</span><input v-model="oAccess.next" class="input" type="password" autocomplete="new-password" /></label>
        <button type="submit" class="button button--fuel" :disabled="bBusy">Cambiar contraseña</button>
      </form>
      <form v-else-if="sOpen === 'token'" @submit.prevent="saveToken">
        <label class="field"><span>Token nuevo de GitHub</span><input v-model="oAccess.token" class="input" type="password" placeholder="github_pat_…" autocomplete="off" /></label>
        <label class="field"><span>Caduca el (opcional)</span><input v-model="oAccess.expires" class="input" type="date" /></label>
        <button type="submit" class="button button--fuel" :disabled="bBusy">Cambiar token</button>
      </form>
      <form v-else-if="sOpen === 'code'" @submit.prevent="renewCode">
        <p v-if="sCode" class="code" translate="no">{{ sCode }}</p>
        <template v-else>
          <label class="field"><span>Contraseña</span><input v-model="oAccess.current" class="input" type="password" autocomplete="current-password" /></label>
          <button type="submit" class="button button--fuel" :disabled="bBusy">Crear un código nuevo</button>
        </template>
      </form>
    </div>
    <p v-if="sError" class="hint hint--warn" role="alert">{{ sError }}</p>
    <button type="button" class="button button--plain leave" @click="leave">{{ bDemo ? 'Salir del ejemplo' : 'Cerrar sesión en este dispositivo' }}</button>
  </div>
</template>

<style scoped>
.settings, form, .block { display: grid; gap: 14px; grid-template-columns: minmax(0, 1fr); }
.settings { gap: 26px; }
.pair { display: grid; grid-template-columns: 1.4fr 1fr; gap: 12px; }
form .button { justify-self: start; }
h3 { font-size: 1.0625rem; font-weight: 660; }
.row { display: flex; flex-wrap: wrap; gap: 8px; }
.row .button { padding: 0 16px; }
.button[aria-expanded='true'] { background: var(--hover); }
.code { font-weight: 640; font-size: 1.125rem; padding: 14px 16px; border-radius: 14px; background: var(--field); color: var(--field-ink); overflow-wrap: anywhere; user-select: all; }
.leave { justify-self: start; margin-left: -10px; }
</style>
