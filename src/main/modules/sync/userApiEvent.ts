import {
  getPortableUserApiSyncData,
  importPortableUserApis,
  onLocalUserApiChanged,
  remapUserApiSelectionToLocal,
  removeUserApisByHashes,
} from '@main/modules/userApi'

export const getLocalUserApiData = async(): Promise<LX.Sync.UserApi.SyncData> => {
  return getPortableUserApiSyncData()
}

const applySelection = (remapped: { apiSource?: string, apiSourceBackups: string[] }) => {
  const patch: Partial<LX.AppSetting> = {}
  const currentPrimary = global.lx?.appSetting?.['common.apiSource']
  const currentBackups = global.lx?.appSetting?.['common.apiSourceBackups'] ?? []
  if (remapped.apiSource !== undefined && remapped.apiSource !== currentPrimary) {
    patch['common.apiSource'] = remapped.apiSource
  }
  if (JSON.stringify(remapped.apiSourceBackups) !== JSON.stringify(currentBackups)) {
    patch['common.apiSourceBackups'] = remapped.apiSourceBackups
  }
  if (Object.keys(patch).length && global.lx?.event_app) {
    global.lx.event_app.update_config(patch, true)
  }
}

export const setLocalUserApiData = async(data: LX.Sync.UserApi.SyncData) => {
  const { remapped } = await importPortableUserApis(
    Array.isArray(data?.apis) ? data.apis : [],
    {
      primaryHash: data?.primaryHash ?? null,
      backupHashes: Array.isArray(data?.backupHashes) ? data.backupHashes : [],
    },
    true,
  )
  applySelection(remapped)
}

export const registerUserApiActionEvent = (sendAction: (action: LX.Sync.UserApi.ActionUserApi) => (void | Promise<void>)) => {
  const offApiChange = onLocalUserApiChanged((event) => {
    switch (event.type) {
      case 'add':
        if (event.apis?.length) void sendAction({ action: 'user_api_add', data: event.apis })
        break
      case 'remove':
        if (event.removedHashes?.length) void sendAction({ action: 'user_api_remove', data: event.removedHashes })
        break
      case 'overwrite':
        if (event.syncData) void sendAction({ action: 'user_api_overwrite', data: event.syncData })
        break
    }
  })

  const onConfigUpdated = (keys: Array<keyof LX.AppSetting>, _setting: Partial<LX.AppSetting>, isRemote: boolean = false) => {
    if (isRemote) return
    if (!keys.includes('common.apiSource') && !keys.includes('common.apiSourceBackups')) return
    void getPortableUserApiSyncData().then(({ primaryHash, backupHashes }) => {
      void sendAction({
        action: 'user_api_set_selection',
        data: { primaryHash, backupHashes },
      })
    }).catch((err) => {
      console.warn('[sync:userApiEvent] build selection action failed:', err)
    })
  }

  global.lx.event_app.on('updated_config', onConfigUpdated)

  return () => {
    offApiChange()
    global.lx.event_app.off('updated_config', onConfigUpdated)
  }
}

export const handleRemoteUserApiAction = async(event: LX.Sync.UserApi.ActionUserApi) => {
  switch (event.action) {
    case 'user_api_overwrite':
      await setLocalUserApiData(event.data)
      break
    case 'user_api_add':
      await importPortableUserApis(Array.isArray(event.data) ? event.data : [], undefined, true)
      break
    case 'user_api_remove':
      await removeUserApisByHashes(Array.isArray(event.data) ? event.data : [], true)
      break
    case 'user_api_set_selection': {
      const remapped = await remapUserApiSelectionToLocal(event.data)
      applySelection(remapped)
      break
    }
    default:
      throw new Error('unknown userApi sync action')
  }
}
