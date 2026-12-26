import { toMD5 } from '@common/utils/nodejs'
import {
  BUILTIN_YTM_API_ID,
  buildPortableUserApiSyncData,
  remapApiSelectionToLocal,
  type PortableUserApiItem,
  type PortableUserApiSelection,
  type PortableUserApiSyncData,
} from '@common/utils/userApiPortable'
import {
  findApiIdsByHashes,
  getScript as readUserApiScript,
  getUserApis,
  getUserApisWithScripts,
  importApi as handleImportApi,
  importPortableUserApisToStore,
  removeApi as handleRemoveApi,
  setAllowShowUpdateAlert as saveAllowShowUpdateAlert,
} from './utils'
import {
  init,
  setApi as setRendererEventApi,
  setBackups as setRendererEventBackups,
  unloadApis,
  unloadAllApis,
  setAllowShowUpdateAlert as setRendererEventAllowShowUpdateAlert,
} from './rendererEvent/rendererEvent'
import { sendUserApiListChange } from '@main/modules/winMain/rendererEvent/userApi'

export interface LocalUserApiChangeEvent {
  type: 'add' | 'remove' | 'overwrite'
  apis?: PortableUserApiItem[]
  removedHashes?: string[]
  syncData?: PortableUserApiSyncData
}

const localChangeListeners = new Set<(event: LocalUserApiChangeEvent) => void>()

export const onLocalUserApiChanged = (listener: (event: LocalUserApiChangeEvent) => void): () => void => {
  localChangeListeners.add(listener)
  return () => {
    localChangeListeners.delete(listener)
  }
}

const emitLocalUserApiChanged = (event: LocalUserApiChangeEvent) => {
  for (const listener of localChangeListeners) {
    try {
      listener(event)
    } catch (err) {
      console.warn('[userApi] local change listener error:', err)
    }
  }
}

export const getApiList = getUserApis
export const getApiScript = readUserApiScript

export const getPortableUserApiSyncData = async(): Promise<PortableUserApiSyncData> => {
  const items = await getUserApisWithScripts()
  const primaryId = global.lx?.appSetting?.['common.apiSource'] ?? ''
  const backupIds = global.lx?.appSetting?.['common.apiSourceBackups'] ?? []
  return buildPortableUserApiSyncData(items, primaryId, backupIds, toMD5)
}

export const importApi = async(script: string): Promise<LX.UserApi.ImportUserApi> => {
  const apiInfo = await handleImportApi(script)
  const apiList = getUserApis()
  const hash = toMD5(script)
  emitLocalUserApiChanged({
    type: 'add',
    apis: [{
      id: apiInfo.id,
      hash,
      name: apiInfo.name ?? '',
      description: apiInfo.description ?? '',
      version: apiInfo.version ?? '',
      author: apiInfo.author ?? '',
      homepage: apiInfo.homepage ?? '',
      allowShowUpdateAlert: apiInfo.allowShowUpdateAlert ?? true,
      script,
    }],
  })
  return {
    apiInfo,
    apiList,
  }
}

export const removeApi = async(ids: string[], isRemote: boolean = false): Promise<LX.UserApi.UserApiInfo[]> => {
  const idSet = new Set(ids)
  const before = await getUserApisWithScripts()
  const removedHashes = before
    .filter(item => idSet.has(item.id) && item.script)
    .map(item => toMD5(item.script))
  await unloadApis([...idSet])
  handleRemoveApi([...idSet])
  const apiList = getUserApis()
  if (isRemote) {
    sendUserApiListChange(apiList)
  } else if (removedHashes.length) {
    emitLocalUserApiChanged({ type: 'remove', removedHashes })
  }
  return apiList
}

export const importPortableUserApis = async(
  incomingItems: PortableUserApiItem[],
  selection?: PortableUserApiSelection,
  isRemote: boolean = false,
): Promise<{
  apiList: LX.UserApi.UserApiInfo[]
  remapped: { apiSource?: string, apiSourceBackups: string[] }
}> => {
  const { added, allWithScripts } = await importPortableUserApisToStore(incomingItems, toMD5)
  const apiList = getUserApis()
  const remapped = selection
    ? remapApiSelectionToLocal(allWithScripts, selection, toMD5)
    : { apiSource: undefined, apiSourceBackups: [] }
  if (added.length) {
    sendUserApiListChange(apiList)
    if (!isRemote) {
      emitLocalUserApiChanged({
        type: 'add',
        apis: added.map(item => ({
          id: item.id,
          hash: item.hash,
          name: item.name ?? '',
          description: item.description ?? '',
          version: item.version ?? '',
          author: item.author ?? '',
          homepage: item.homepage ?? '',
          allowShowUpdateAlert: item.allowShowUpdateAlert ?? true,
          script: item.script,
        })),
      })
    }
  }
  return { apiList, remapped }
}

export const removeUserApisByHashes = async(hashes: string[], isRemote: boolean = false): Promise<LX.UserApi.UserApiInfo[]> => {
  const ids = await findApiIdsByHashes(hashes, toMD5)
  if (!ids.length) return getUserApis()
  const idSet = new Set(ids)
  const currentPrimary = global.lx?.appSetting?.['common.apiSource'] ?? ''
  const currentBackups = global.lx?.appSetting?.['common.apiSourceBackups'] ?? []
  const nextBackups = currentBackups.filter(id => !idSet.has(id))
  const remainingUserApis = getUserApis().filter(api => !idSet.has(api.id))
  const settingPatch: Partial<LX.AppSetting> = {}
  if (idSet.has(currentPrimary)) {
    const nextPrimary = nextBackups[0] ?? remainingUserApis[0]?.id ?? BUILTIN_YTM_API_ID
    settingPatch['common.apiSource'] = nextPrimary
    const filteredBackups = nextBackups.filter(id => id !== nextPrimary)
    if (JSON.stringify(filteredBackups) !== JSON.stringify(currentBackups)) {
      settingPatch['common.apiSourceBackups'] = filteredBackups
    }
  } else if (nextBackups.length !== currentBackups.length) {
    settingPatch['common.apiSourceBackups'] = nextBackups
  }
  if (Object.keys(settingPatch).length && global.lx?.event_app) {
    global.lx.event_app.update_config(settingPatch, isRemote)
  }
  return removeApi(ids, isRemote)
}

export const remapUserApiSelectionToLocal = async(
  selection: PortableUserApiSelection,
): Promise<{ apiSource?: string, apiSourceBackups: string[] }> => {
  const localItems = await getUserApisWithScripts()
  return remapApiSelectionToLocal(localItems, selection, toMD5)
}

export const setApi = setRendererEventApi
export const setBackups = setRendererEventBackups

export const setAllowShowUpdateAlert = (id: string, enable: boolean) => {
  saveAllowShowUpdateAlert(id, enable)
  setRendererEventAllowShowUpdateAlert(id, enable)
}


export * from './rendererEvent/rendererEvent'

export default () => {
  init()

  global.lx.event_app.on('main_window_close', () => {
    void unloadAllApis().catch(err => { console.log(err) })
  })
}
