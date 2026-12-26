import { beforeEach, describe, expect, it, vi } from 'vitest'
import defaultSetting from '@common/defaultSetting'
import { toMD5 } from '@common/utils/nodejs'
import { BUILTIN_YTM_API_ID } from '@common/utils/userApiPortable'
import { removeUserApisByHashes } from './index'

const state = vi.hoisted(() => {
  const apis: Array<LX.UserApi.UserApiInfo & { script: string }> = []
  const updateConfig = vi.fn()
  const unloadApis = vi.fn(async() => {})
  const sendUserApiListChange = vi.fn()
  return { apis, updateConfig, unloadApis, sendUserApiListChange }
})

vi.mock('./utils', () => ({
  getUserApis: () => state.apis.map(({ script: _s, ...info }) => info),
  getUserApisWithScripts: async() => state.apis.map(item => ({ ...item })),
  findApiIdsByHashes: async(hashes: string[], hashFn: (s: string) => string) => {
    const set = new Set(hashes)
    return state.apis.filter(item => set.has(hashFn(item.script))).map(item => item.id)
  },
  removeApi: (ids: string[]) => {
    const set = new Set(ids)
    for (let i = state.apis.length - 1; i >= 0; i--) {
      if (set.has(state.apis[i].id)) state.apis.splice(i, 1)
    }
  },
  getScript: async() => '',
  importApi: vi.fn(),
  importPortableUserApisToStore: vi.fn(),
  setAllowShowUpdateAlert: vi.fn(),
}))

vi.mock('./rendererEvent/rendererEvent', () => ({
  init: vi.fn(),
  setApi: vi.fn(),
  setBackups: vi.fn(),
  unloadApis: state.unloadApis,
  unloadAllApis: vi.fn(async() => {}),
  setAllowShowUpdateAlert: vi.fn(),
}))

vi.mock('@main/modules/winMain/rendererEvent/userApi', () => ({
  sendUserApiListChange: state.sendUserApiListChange,
}))

const makeApi = (id: string, script: string): LX.UserApi.UserApiInfo & { script: string } => ({
  id,
  name: id,
  description: '',
  allowShowUpdateAlert: true,
  script,
})

describe('removeUserApisByHashes active primary fallback', () => {
  beforeEach(() => {
    state.apis.length = 0
    state.updateConfig.mockClear()
    state.unloadApis.mockClear()
    state.sendUserApiListChange.mockClear()
    global.lx = {
      appSetting: { ...defaultSetting },
      event_app: {
        update_config: (patch: Partial<LX.AppSetting>, isRemote?: boolean) => {
          state.updateConfig(patch, isRemote)
          Object.assign(global.lx.appSetting, patch)
        },
      },
    } as any
  })

  it('promotes the first remaining backup and removes it from common.apiSourceBackups', async() => {
    const primary = makeApi('user_api_1', 'console.log("p1")')
    const backup = makeApi('user_api_2', 'console.log("b1")')
    const other = makeApi('user_api_3', 'console.log("o1")')
    state.apis.push(primary, backup, other)
    global.lx.appSetting['common.apiSource'] = primary.id
    global.lx.appSetting['common.apiSourceBackups'] = [backup.id]

    await removeUserApisByHashes([toMD5(primary.script)], true)

    expect(state.updateConfig).toHaveBeenCalledWith({
      'common.apiSource': backup.id,
      'common.apiSourceBackups': [],
    }, true)
    expect(state.apis.map(a => a.id)).toEqual([backup.id, other.id])
  })

  it('falls back to a remaining custom API when no backup is selected', async() => {
    const primary = makeApi('user_api_1', 'console.log("p2")')
    const remaining = makeApi('user_api_2', 'console.log("r2")')
    state.apis.push(primary, remaining)
    global.lx.appSetting['common.apiSource'] = primary.id
    global.lx.appSetting['common.apiSourceBackups'] = []

    await removeUserApisByHashes([toMD5(primary.script)], true)

    expect(state.updateConfig).toHaveBeenCalledWith({
      'common.apiSource': remaining.id,
    }, true)
  })

  it('falls back to ytm_builtin when the last custom API is removed remotely', async() => {
    const only = makeApi('user_api_only', 'console.log("only")')
    state.apis.push(only)
    global.lx.appSetting['common.apiSource'] = only.id
    global.lx.appSetting['common.apiSourceBackups'] = []

    await removeUserApisByHashes([toMD5(only.script)], true)

    expect(state.updateConfig).toHaveBeenCalledWith({
      'common.apiSource': BUILTIN_YTM_API_ID,
    }, true)
  })
})
