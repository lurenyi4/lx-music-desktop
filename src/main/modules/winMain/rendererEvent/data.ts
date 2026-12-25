import { DATA_KEYS, STORE_NAMES } from '@common/constants'
import { WIN_MAIN_RENDERER_EVENT_NAME } from '@common/ipcNames'
import { mainOn, mainHandle } from '@common/mainIpc'
import { normalizeManualVersionPrefsPayload, type ManualVersionPrefsPayload } from '@common/utils/musicVersion'
import getStore from '@main/utils/store'
import { sendEvent } from '@main/modules/winMain/main'

const manualVersionSaveListeners = new Set<(payload: ManualVersionPrefsPayload) => void>()

export const onLocalManualVersionPrefsSaved = (listener: (payload: ManualVersionPrefsPayload) => void): () => void => {
  manualVersionSaveListeners.add(listener)
  return () => {
    manualVersionSaveListeners.delete(listener)
  }
}

const notifyManualVersionSaved = (data: unknown) => {
  if (!manualVersionSaveListeners.size) return
  const payload = normalizeManualVersionPrefsPayload(data)
  for (const listener of manualVersionSaveListeners) {
    try {
      listener(payload)
    } catch (err) {
      console.warn('[data] manualVersion listener error:', err)
    }
  }
}

export const sendManualVersionPrefsChange = (payload: ManualVersionPrefsPayload) => {
  sendEvent(WIN_MAIN_RENDERER_EVENT_NAME.manual_version_prefs_change, payload)
}

export default () => {
  mainHandle<string, any>(WIN_MAIN_RENDERER_EVENT_NAME.get_data, ({ params: path }) => {
    return getStore(STORE_NAMES.DATA).get(path) as any
  })

  mainOn<{
    path: string
    data: any
  }>(WIN_MAIN_RENDERER_EVENT_NAME.save_data, ({ params: { path, data } }) => {
    getStore(STORE_NAMES.DATA).set(path, data)
    if (path === DATA_KEYS.manualVersionPrefs) notifyManualVersionSaved(data)
  })

  mainHandle<{
    path: string
    data: any
  }>(WIN_MAIN_RENDERER_EVENT_NAME.save_data, async({ params: { path, data } }) => {
    getStore(STORE_NAMES.DATA).set(path, data)
    if (path === DATA_KEYS.manualVersionPrefs) notifyManualVersionSaved(data)
  })
}
