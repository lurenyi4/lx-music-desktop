import type { PortableSetting } from '@common/utils/portableSetting'
import type { ManualVersionPrefsPayload } from '@common/utils/musicVersion'
import type { PortableUserApiItem, PortableUserApiSelection, PortableUserApiSyncData } from '@common/utils/userApiPortable'

declare global {
  namespace LX {
    namespace Sync {
      namespace UserApi {
        type SyncItem = PortableUserApiItem
        type SyncSelection = PortableUserApiSelection
        type SyncData = PortableUserApiSyncData
        type ActionUserApi =
          | { action: 'user_api_overwrite', data: SyncData }
          | { action: 'user_api_add', data: SyncItem[] }
          | { action: 'user_api_remove', data: string[] }
          | { action: 'user_api_set_selection', data: SyncSelection }
      }

      namespace Setting {
        interface SyncData {
          version: 1
          portable: PortableSetting
        }
        type ActionSetting =
          | { action: 'setting_overwrite', data: SyncData }
          | { action: 'setting_update', data: Partial<PortableSetting> }
      }

      namespace ManualVersion {
        type SyncData = ManualVersionPrefsPayload
        type ActionManualVersion =
          | { action: 'manual_version_overwrite', data: SyncData }
          | { action: 'manual_version_merge', data: SyncData }
      }
    }
  }
}

export {}
