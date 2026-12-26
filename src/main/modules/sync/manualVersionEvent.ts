import { DATA_KEYS, STORE_NAMES } from '@common/constants'
import { mergeManualVersionPrefsPayloads, normalizeManualVersionPrefsPayload } from '@common/utils/musicVersion'
import getStore from '@main/utils/store'
import { onLocalManualVersionPrefsSaved, sendManualVersionPrefsChange } from '@main/modules/winMain/rendererEvent/data'

export const getLocalManualVersionData = async(): Promise<LX.Sync.ManualVersion.SyncData> => {
  const raw = getStore(STORE_NAMES.DATA).get(DATA_KEYS.manualVersionPrefs)
  return normalizeManualVersionPrefsPayload(raw)
}

export const setLocalManualVersionData = async(data: LX.Sync.ManualVersion.SyncData) => {
  const store = getStore(STORE_NAMES.DATA)
  const prevRaw = store.get(DATA_KEYS.manualVersionPrefs)
  // Timestamp-monotonic merge protects newer local manual pins from being wiped by older peer snapshots.
  const { payload, changed } = mergeManualVersionPrefsPayloads(prevRaw, data)
  if (!changed) return
  store.set(DATA_KEYS.manualVersionPrefs, payload)
  sendManualVersionPrefsChange(payload)
}

export const registerManualVersionActionEvent = (sendAction: (action: LX.Sync.ManualVersion.ActionManualVersion) => (void | Promise<void>)) => {
  return onLocalManualVersionPrefsSaved((payload) => {
    void sendAction({ action: 'manual_version_merge', data: payload })
  })
}

export const handleRemoteManualVersionAction = async(event: LX.Sync.ManualVersion.ActionManualVersion) => {
  switch (event.action) {
    case 'manual_version_overwrite':
    case 'manual_version_merge':
      await setLocalManualVersionData(event.data)
      break
    default:
      throw new Error('unknown manualVersion sync action')
  }
}
