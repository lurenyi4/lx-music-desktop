import {
  applyPortableSettingToDesktop,
  extractPortableSetting,
  normalizeDesktopLangId,
  PORTABLE_SETTING_KEYS,
  type PortableSetting,
} from '@common/utils/portableSetting'

const PORTABLE_KEY_SET = new Set<string>(PORTABLE_SETTING_KEYS)

export const getLocalSettingData = async(): Promise<LX.Sync.Setting.SyncData> => {
  return {
    version: 1,
    portable: extractPortableSetting(global.lx.appSetting),
  }
}

const applyPortablePatch = async(portable: Partial<PortableSetting>) => {
  const patch = applyPortableSettingToDesktop(portable, global.lx.appSetting)
  if (!Object.keys(patch).length) return
  global.lx.event_app.update_config(patch, true)
}

export const setLocalSettingData = async(data: LX.Sync.Setting.SyncData) => {
  if (!data || typeof data.portable !== 'object' || data.portable == null) return
  await applyPortablePatch(data.portable)
}

export const registerSettingActionEvent = (sendAction: (action: LX.Sync.Setting.ActionSetting) => (void | Promise<void>)) => {
  const onConfigUpdated = (_keys: Array<keyof LX.AppSetting>, updatedSetting: Partial<LX.AppSetting>, isRemote: boolean = false) => {
    if (isRemote) return
    const delta: Record<string, any> = {}
    let hasPortable = false
    for (const [key, val] of Object.entries(updatedSetting)) {
      if (key === 'common.langId') {
        const normalizedLang = normalizeDesktopLangId(val)
        if (normalizedLang !== undefined) {
          delta[key] = normalizedLang
          hasPortable = true
        }
      } else if (PORTABLE_KEY_SET.has(key)) {
        delta[key] = val
        hasPortable = true
      } else if (key === 'theme.id' && typeof val === 'string' && val) {
        if (val === 'auto') {
          delta.autoTheme = true
          const lightId = global.lx.appSetting['theme.lightId']
          if (lightId && lightId !== 'auto') delta.themeId = lightId
        } else {
          delta.autoTheme = false
          delta.themeId = val
        }
        hasPortable = true
      }
    }
    if (!hasPortable) return
    void sendAction({ action: 'setting_update', data: delta as Partial<PortableSetting> })
  }

  global.lx.event_app.on('updated_config', onConfigUpdated)

  return () => {
    global.lx.event_app.off('updated_config', onConfigUpdated)
  }
}

export const handleRemoteSettingAction = async(event: LX.Sync.Setting.ActionSetting) => {
  switch (event.action) {
    case 'setting_overwrite':
      await setLocalSettingData(event.data)
      break
    case 'setting_update':
      await applyPortablePatch(event.data)
      break
    default:
      throw new Error('unknown setting sync action')
  }
}
