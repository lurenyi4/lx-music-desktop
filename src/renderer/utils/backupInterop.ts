import { adaptImportedSettingForDesktop, type ApiSourceRemapResult } from '@common/utils/portableSetting'
import type { ManualVersionPrefsPayload } from '@common/utils/musicVersion'
import type { PortableUserApiItem, PortableUserApiSelection, PortableUserApiSyncData } from '@common/utils/userApiPortable'
import { stripSensitiveSetting } from './sensitiveSetting'

export interface SettingV2BackupPayload {
  type: 'setting_v2'
  platform: 'desktop'
  data: LX.AppSetting
  userApis: PortableUserApiItem[]
  apiSourceRefs: PortableUserApiSelection
}

export interface AllDataV2BackupPayload {
  type: 'allData_v2'
  platform: 'desktop'
  setting: LX.AppSetting
  playList: any[]
  dislikeRules: string
  manualVersionPrefs: ManualVersionPrefsPayload
  userApis: PortableUserApiItem[]
  apiSourceRefs: PortableUserApiSelection
}

export const buildSettingV2BackupPayload = (
  setting: LX.AppSetting,
  userApiData: PortableUserApiSyncData,
): SettingV2BackupPayload => {
  return {
    type: 'setting_v2',
    platform: 'desktop',
    data: stripSensitiveSetting(setting),
    userApis: userApiData.apis,
    apiSourceRefs: {
      primaryHash: userApiData.primaryHash,
      backupHashes: userApiData.backupHashes,
    },
  }
}

export const buildAllDataV2BackupPayload = (params: {
  setting: LX.AppSetting
  playList: any[]
  dislikeRules: string
  manualVersionPrefs: ManualVersionPrefsPayload
  userApiData: PortableUserApiSyncData
}): AllDataV2BackupPayload => {
  return {
    type: 'allData_v2',
    platform: 'desktop',
    setting: stripSensitiveSetting(params.setting),
    playList: params.playList,
    dislikeRules: params.dislikeRules,
    manualVersionPrefs: params.manualVersionPrefs,
    userApis: params.userApiData.apis,
    apiSourceRefs: {
      primaryHash: params.userApiData.primaryHash,
      backupHashes: params.userApiData.backupHashes,
    },
  }
}

export interface ExtendedBackupImportDeps {
  importPortableUserApis: (
    apis: PortableUserApiItem[],
    selection?: PortableUserApiSelection,
  ) => Promise<{
    apiList: LX.UserApi.UserApiInfo[]
    remapped: { apiSource?: string, apiSourceBackups: string[] }
  }>
  onApiListUpdated?: (apiList: LX.UserApi.UserApiInfo[]) => void
  overwriteDislikeRules?: (rules: string) => Promise<void>
  mergeManualVersionPrefs?: (payload: unknown) => Promise<unknown>
}

export const applyExtendedBackupPayload = async(
  configData: Record<string, any> | null | undefined,
  deps: ExtendedBackupImportDeps,
): Promise<{
  remappedApi?: ApiSourceRemapResult
  latestApiList?: LX.UserApi.UserApiInfo[]
}> => {
  if (!configData || typeof configData !== 'object') return {}

  let remappedApi: ApiSourceRemapResult | undefined
  let latestApiList: LX.UserApi.UserApiInfo[] | undefined

  const incomingApis = Array.isArray(configData.userApis) ? configData.userApis as PortableUserApiItem[] : []
  const hasRefs = configData.apiSourceRefs != null && typeof configData.apiSourceRefs === 'object'
  if (incomingApis.length || hasRefs) {
    const selection: PortableUserApiSelection | undefined = hasRefs
      ? {
          primaryHash: typeof configData.apiSourceRefs.primaryHash === 'string' ? configData.apiSourceRefs.primaryHash : null,
          backupHashes: Array.isArray(configData.apiSourceRefs.backupHashes) ? configData.apiSourceRefs.backupHashes : [],
        }
      : undefined
    const res = await deps.importPortableUserApis(incomingApis, selection)
    latestApiList = res.apiList
    deps.onApiListUpdated?.(res.apiList)
    if (selection) {
      remappedApi = res.remapped
    }
  }

  if (typeof configData.dislikeRules === 'string' && deps.overwriteDislikeRules) {
    await deps.overwriteDislikeRules(configData.dislikeRules)
  }

  if (configData.manualVersionPrefs && typeof configData.manualVersionPrefs === 'object' && deps.mergeManualVersionPrefs) {
    await deps.mergeManualVersionPrefs(configData.manualVersionPrefs)
  }

  return {
    remappedApi,
    latestApiList,
  }
}

export const prepareImportedSettingPatch = (params: {
  rawSetting: Record<string, any> | null | undefined
  explicitPlatform?: unknown
  remappedApi?: ApiSourceRemapResult
  availableApiIds?: ReadonlySet<string>
}): Partial<LX.AppSetting> => {
  return adaptImportedSettingForDesktop(
    params.rawSetting,
    params.explicitPlatform,
    params.remappedApi,
    params.availableApiIds,
  )
}

export const buildImportedUserListUpdate = (
  listData: LX.List.UserListInfo,
  targetList: LX.List.UserListInfo,
): LX.List.UserListInfo => {
  return {
    name: targetList.name,
    id: listData.id,
    source: listData.source,
    sourceListId: listData.sourceListId,
    locationUpdateTime: targetList.locationUpdateTime,
    cover: Object.prototype.hasOwnProperty.call(listData, 'cover') ? listData.cover : targetList.cover,
    desc: Object.prototype.hasOwnProperty.call(listData, 'desc') ? listData.desc : targetList.desc,
    author: Object.prototype.hasOwnProperty.call(listData, 'author') ? listData.author : targetList.author,
  }
}
