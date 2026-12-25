/* The refuels, in memory and in sync.

     GitHub (private repo, one encrypted file)  <- source of truth
        |            ^
        v            |  queue of changes not sent yet
     base  +  queue  =  what the screen shows

   Every change goes to the queue and is on screen at once. The queue is sent a moment
   later as one commit. If another device saved first, its version is downloaded, the
   queue is applied on top and it is sent again. Without network the queue waits, also
   between visits: the local copy (encrypted too) lives in IndexedDB. */

import { computed, ref, shallowRef } from 'vue'
import { DATA_PATH, DATA_REPO } from '../config'
import { applyOps, emptyDoc, parseDoc, type DataDoc, type Op, type Refuel, type Settings } from '../domain/types'
import { open, seal, type Sealed } from './crypto'
import { demoDoc } from './demo'
import { ConflictError } from './github'
import { idbGet, idbSet } from './idb'
import { session } from './session'

export type SyncStatus = 'idle' | 'loading' | 'saving' | 'offline' | 'error'

const KEY_BASE = 'base'
const KEY_QUEUE = 'queue'
const SEND_DELAY_MS = 600
const MAX_ATTEMPTS = 4

const oBase = shallowRef<{ doc: DataDoc; sha: string | null } | null>(null)
const aQueue = shallowRef<Op[]>([])
const sStatus = ref<SyncStatus>('loading')
const sError = ref('')
let iSendTimer: ReturnType<typeof setTimeout> | undefined
let oLock: Promise<unknown> = Promise.resolve()

const oDoc = computed<DataDoc>(() => (oBase.value ? applyOps(oBase.value.doc, aQueue.value) : emptyDoc()))
const aRefuels = computed(() => oDoc.value.refuels)
const oSettings = computed(() => oDoc.value.settings)
const bReady = computed(() => oBase.value !== null)
const iPending = computed(() => aQueue.value.length)

const isDemo = (): boolean => session.sState.value === 'demo'
const masterKey = (): CryptoKey => {
  if (!session.oMasterKey.value) throw new Error('No hay sesión abierta.')
  return session.oMasterKey.value
}

/** Reads and writes never overlap: a slow read must not put an older version back. */
const exclusive = <T>(fnTask: () => Promise<T>): Promise<T> => {
  const oRun = oLock.then(fnTask, fnTask)
  oLock = oRun.catch(() => undefined)
  return oRun
}

const saveLocalBase = async (sText: string | null, sSha: string | null) => idbSet(KEY_BASE, { sText, sSha })
const saveLocalQueue = async () => idbSet(KEY_QUEUE, await seal(masterKey(), JSON.stringify(aQueue.value)))

async function restoreLocal(): Promise<void> {
  try {
    const oLocal = await idbGet<{ sText: string | null; sSha: string | null }>(KEY_BASE)
    const oLocalQueue = await idbGet<Sealed>(KEY_QUEUE)
    if (oLocalQueue) aQueue.value = JSON.parse(await open(masterKey(), oLocalQueue)) as Op[]
    if (oLocal?.sText) {
      oBase.value = { doc: parseDoc(JSON.parse(await open(masterKey(), JSON.parse(oLocal.sText) as Sealed))), sha: oLocal.sSha }
    }
  } catch {
    // Written with another key (the app was set up again): start from the server copy
    aQueue.value = []
  }
}

async function pull(): Promise<void> {
  const oFile = await session.oClient.value!.readFile(DATA_REPO, DATA_PATH)
  if (oFile && oFile.sha === oBase.value?.sha) return
  const oNewDoc = oFile ? parseDoc(JSON.parse(await open(masterKey(), JSON.parse(oFile.text) as Sealed))) : emptyDoc()
  oBase.value = { doc: oNewDoc, sha: oFile?.sha ?? null }
  await saveLocalBase(oFile?.text ?? null, oFile?.sha ?? null)
}

const describe = (aOps: Op[]): string => {
  // Commit messages are readable by anyone with access to the repo: no amounts, no places
  const iRefuels = new Set(aOps.flatMap((oOp) => (oOp.kind === 'upsert' ? [oOp.refuel.id] : oOp.kind === 'delete' ? [oOp.id] : []))).size
  return iRefuels ? `Cambios en ${iRefuels} repostaje${iRefuels === 1 ? '' : 's'}` : 'Ajustes'
}

async function push(): Promise<void> {
  for (let iAttempt = 1; aQueue.value.length > 0; iAttempt++) {
    if (!oBase.value) await pull()
    const aSending = aQueue.value
    const oNext = applyOps(oBase.value!.doc, aSending)
    const sText = JSON.stringify(await seal(masterKey(), JSON.stringify(oNext)))
    try {
      const sSha = await session.oClient.value!.writeFile(DATA_REPO, DATA_PATH, sText, oBase.value!.sha, describe(aSending))
      oBase.value = { doc: oNext, sha: sSha }
      // Changes made while this was in flight stay for the next round
      aQueue.value = aQueue.value.slice(aSending.length)
      await saveLocalBase(sText, sSha)
      await saveLocalQueue()
      iAttempt = 0
    } catch (oError) {
      if (!(oError instanceof ConflictError) || iAttempt >= MAX_ATTEMPTS) throw oError
      await pull()
    }
  }
}

function sync(): Promise<void> {
  if (isDemo() || !session.oClient.value) return Promise.resolve()
  return exclusive(async () => {
    if (!navigator.onLine) {
      sStatus.value = 'offline'
      return
    }
    try {
      sStatus.value = aQueue.value.length ? 'saving' : 'loading'
      await pull()
      if (aQueue.value.length) {
        sStatus.value = 'saving'
        await push()
      }
      sStatus.value = 'idle'
      sError.value = ''
    } catch (oError) {
      // fetch() rejects with TypeError when there is no network
      const bNoNetwork = oError instanceof TypeError || !navigator.onLine
      sStatus.value = bNoNetwork ? 'offline' : 'error'
      sError.value = bNoNetwork ? '' : oError instanceof Error ? oError.message : String(oError)
    }
  })
}

async function init(): Promise<void> {
  if (isDemo()) {
    oBase.value = { doc: demoDoc(), sha: null }
    aQueue.value = []
    sStatus.value = 'idle'
    return
  }
  sStatus.value = 'loading'
  await restoreLocal()
  await sync()
}

async function apply(aOps: Op[]): Promise<void> {
  // Plain copies: Vue proxies cannot be stored
  aQueue.value = [...aQueue.value, ...(JSON.parse(JSON.stringify(aOps)) as Op[])]
  if (isDemo()) return
  await saveLocalQueue()
  clearTimeout(iSendTimer)
  iSendTimer = setTimeout(() => void sync(), SEND_DELAY_MS)
}

const now = (): string => new Date().toISOString()

const saveRefuel = (oRefuel: Refuel): Promise<void> => apply([{ kind: 'upsert', refuel: { ...oRefuel, updatedAt: now() } }])
const removeRefuel = (sId: string): Promise<void> => apply([{ kind: 'delete', id: sId, at: now() }])
const saveSettings = (oNew: Omit<Settings, 'updatedAt'>): Promise<void> => apply([{ kind: 'settings', settings: { ...oNew, updatedAt: now() } }])

/** Adds the records of a file. The same file twice does not duplicate them: ids decide. */
async function importDoc(oRaw: Partial<DataDoc>): Promise<{ iAdded: number; iSkipped: number }> {
  const oIncoming = parseDoc(oRaw)
  const oKnown = new Set(aRefuels.value.map((oItem) => oItem.id))
  const aNew = oIncoming.refuels.filter((oItem) => !oKnown.has(oItem.id))
  const aOps: Op[] = aNew.map((oItem) => ({ kind: 'upsert', refuel: { ...oItem, updatedAt: now() } }))
  if (oRaw.settings && aRefuels.value.length === 0) aOps.push({ kind: 'settings', settings: { ...oIncoming.settings, updatedAt: now() } })
  if (aOps.length) await apply(aOps)
  return { iAdded: aNew.length, iSkipped: (oRaw.refuels?.length ?? 0) - aNew.length }
}

function reset(): void {
  clearTimeout(iSendTimer)
  oBase.value = null
  aQueue.value = []
  sStatus.value = 'loading'
  sError.value = ''
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void sync())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && bReady.value) void sync()
  })
}

export const store = {
  oDoc, aRefuels, oSettings, bReady, iPending, sStatus, sError,
  init, sync, saveRefuel, removeRefuel, saveSettings, importDoc, reset,
}
