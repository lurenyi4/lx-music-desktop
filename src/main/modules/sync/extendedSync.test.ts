import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import defaultSetting from '@common/defaultSetting'
import { toMD5 } from '@common/utils/nodejs'
import { mergeManualVersionPrefsPayloads, normalizeManualVersionPrefsPayload } from '@common/utils/musicVersion'
import { extractPortableSetting } from '@common/utils/portableSetting'
import { buildPortableUserApiSyncData } from '@common/utils/userApiPortable'
import { buildUserListInfoFull } from './listEvent'
import clientSyncHandler from './client/sync/handler'
import { featureVersion as serverFeatureVersion } from './server/modules'
import { featureVersion as clientFeatureVersion } from './client/modules'
import * as serverUserApi from './server/modules/userApi'
import * as serverSetting from './server/modules/setting'
import * as serverManualVersion from './server/modules/manualVersion'
import { updateUserLists } from '@main/worker/dbService/modules/list/dbHelper'

const mockState = vi.hoisted(() => {
  const dataStore = new Map<string, any>()
  const userApis: Array<LX.UserApi.UserApiInfo & { script: string }> = []
  const localUserApiListeners = new Set<(event: any) => void>()
  const localManualVersionListeners = new Set<(payload: any) => void>()
  const sendManualVersionPrefsChange = vi.fn()
  const sendUserApiListChange = vi.fn()
  return {
    dataStore,
    userApis,
    localUserApiListeners,
    localManualVersionListeners,
    sendManualVersionPrefsChange,
    sendUserApiListChange,
  }
})

vi.mock('@main/utils/store', () => ({
  default: () => ({
    get: (key: string) => mockState.dataStore.get(key),
    set: (key: string, val: any) => { mockState.dataStore.set(key, val) },
  }),
}))

vi.mock('@main/modules/winMain', () => ({
  removeSelectModeListener: vi.fn(),
  sendCloseSelectMode: vi.fn(),
  sendSelectMode: vi.fn(),
  sendClientStatus: vi.fn(),
  sendServerStatus: vi.fn(),
}))

vi.mock('@main/modules/winMain/rendererEvent/data', () => ({
  onLocalManualVersionPrefsSaved: (listener: (payload: any) => void) => {
    mockState.localManualVersionListeners.add(listener)
    return () => { mockState.localManualVersionListeners.delete(listener) }
  },
  sendManualVersionPrefsChange: mockState.sendManualVersionPrefsChange,
}))

vi.mock('@main/modules/userApi', async() => {
  const { buildPortableUserApiSyncData: buildSync, remapApiSelectionToLocal } = await import('@common/utils/userApiPortable')
  const { toMD5: md5 } = await import('@common/utils/nodejs')
  return {
    getPortableUserApiSyncData: async() => buildSync(
      mockState.userApis,
      global.lx.appSetting['common.apiSource'],
      global.lx.appSetting['common.apiSourceBackups'],
      md5,
    ),
    importPortableUserApis: async(incoming: any[], selection?: any) => {
      const seen = new Set(mockState.userApis.map(i => md5(i.script)))
      for (const item of incoming) {
        if (!item?.script) continue
        const h = md5(item.script)
        if (seen.has(h)) continue
        seen.add(h)
        mockState.userApis.push({
          id: item.id,
          name: item.name,
          description: item.description ?? '',
          version: item.version ?? '',
          author: item.author ?? '',
          homepage: item.homepage ?? '',
          allowShowUpdateAlert: item.allowShowUpdateAlert ?? true,
          script: item.script,
        })
      }
      const apiList = mockState.userApis.map(({ script: _s, ...info }) => info)
      mockState.sendUserApiListChange(apiList)
      const remapped = selection ? remapApiSelectionToLocal(mockState.userApis, selection, md5) : { apiSource: undefined, apiSourceBackups: [] }
      return { apiList, remapped }
    },
    removeUserApisByHashes: async(hashes: string[]) => {
      const hashSet = new Set(hashes)
      for (let i = mockState.userApis.length - 1; i >= 0; i--) {
        if (hashSet.has(md5(mockState.userApis[i].script))) mockState.userApis.splice(i, 1)
      }
      return mockState.userApis.map(({ script: _s, ...info }) => info)
    },
    remapUserApiSelectionToLocal: async(selection: any) => remapApiSelectionToLocal(mockState.userApis, selection, md5),
    onLocalUserApiChanged: (listener: (event: any) => void) => {
      mockState.localUserApiListeners.add(listener)
      return () => { mockState.localUserApiListeners.delete(listener) }
    },
  }
})

// Mock db for dbHelper.updateUserLists metadata preservation test
const dbMockState = vi.hoisted(() => {
  const rows = new Map<string, any>()
  const ranUpdates: any[] = []
  return { rows, ranUpdates }
})

vi.mock('@main/worker/dbService/db', () => ({
  getDB: () => ({
    prepare: (sql: string) => {
      if (sql.includes('SELECT "cover"')) {
        return {
          get: (id: string) => dbMockState.rows.get(id),
        }
      }
      return {
        run: (params: any) => {
          dbMockState.ranUpdates.push(params)
          dbMockState.rows.set(params.id, { ...dbMockState.rows.get(params.id), ...params })
        },
      }
    },
    transaction: (fn: any) => fn,
  }),
}))

const makeOnlineSong = (id: string): LX.Music.MusicInfoOnline => ({
  id,
  name: `Song ${id}`,
  singer: 'Artist',
  source: 'wy',
  interval: '03:00',
  meta: {
    songId: id,
    albumName: 'Album',
    picUrl: '',
    qualitys: [{ type: '128k', size: '3MB' }],
    _qualitys: { '128k': { size: '3MB' } },
  },
})

const setupGlobalLx = () => {
  const emitter = new EventEmitter()
  const appSetting: LX.AppSetting = { ...defaultSetting }
  const eventApp = Object.assign(emitter, {
    update_config: vi.fn((patch: Partial<LX.AppSetting>, isRemote: boolean = false) => {
      const keys = Object.keys(patch) as Array<keyof LX.AppSetting>
      Object.assign(appSetting, patch)
      emitter.emit('updated_config', keys, patch, isRemote)
    }),
  })
  ;(globalThis as any).lx = {
    appSetting,
    event_app: eventApp,
  }
  return { appSetting, eventApp }
}

beforeEach(() => {
  mockState.dataStore.clear()
  mockState.userApis.splice(0)
  mockState.localUserApiListeners.clear()
  mockState.localManualVersionListeners.clear()
  mockState.sendManualVersionPrefsChange.mockReset()
  mockState.sendUserApiListChange.mockReset()
  dbMockState.rows.clear()
  dbMockState.ranUpdates.splice(0)
  setupGlobalLx()
})

describe('list:1 MD5 parity & dbHelper.updateUserLists metadata protection', () => {
  it('buildUserListInfoFull matches mobile exact 9-key order and null normalization', () => {
    const built = buildUserListInfoFull({
      id: 'list_1',
      name: 'Fav',
      source: 'wy',
      sourceListId: '99',
      locationUpdateTime: null,
      list: [],
    })
    expect(Object.keys(built)).toEqual([
      'id',
      'name',
      'source',
      'sourceListId',
      'locationUpdateTime',
      'cover',
      'desc',
      'author',
      'list',
    ])
    expect(built.cover).toBeNull()
    expect(built.desc).toBeNull()
    expect(built.author).toBeNull()
  })

  it('dbHelper.updateUserLists preserves existing cover/desc/author when keys are omitted', () => {
    dbMockState.rows.set('list_1', {
      id: 'list_1',
      name: 'Old Name',
      source: 'wy',
      sourceListId: '99',
      locationUpdateTime: 100,
      position: 0,
      cover: 'https://img.example/keep.jpg',
      desc: 'Keep desc',
      author: 'Keep author',
    })

    // Incoming remote list_update from legacy client omits cover/desc/author keys
    updateUserLists([{
      id: 'list_1',
      name: 'Renamed',
      source: 'wy',
      sourceListId: '99',
      locationUpdateTime: 200,
      position: 0,
    }])

    expect(dbMockState.ranUpdates).toHaveLength(1)
    expect(dbMockState.ranUpdates[0]).toMatchObject({
      id: 'list_1',
      name: 'Renamed',
      cover: 'https://img.example/keep.jpg',
      desc: 'Keep desc',
      author: 'Keep author',
    })
  })
})

describe('opt-in sync negotiation & backward compatibility', () => {
  it('advertises all 5 modules at version 1 and negotiates cleanly with both full and legacy peers', async() => {
    expect(serverFeatureVersion).toEqual({
      list: 1,
      dislike: 1,
      userApi: 1,
      setting: 1,
      manualVersion: 1,
    })
    expect(clientFeatureVersion).toEqual(serverFeatureVersion)

    const fakeSocket: any = {}
    const full = await clientSyncHandler.getEnabledFeatures(fakeSocket, 'desktop-app', serverFeatureVersion)
    expect(full).toEqual({
      list: { skipSnapshot: false },
      dislike: { skipSnapshot: false },
      userApi: { skipSnapshot: false },
      setting: { skipSnapshot: false },
      manualVersion: { skipSnapshot: false },
    })

    // Legacy server supporting only list: 1 and dislike: 1
    const legacy = await clientSyncHandler.getEnabledFeatures(fakeSocket, 'desktop-app', { list: 1, dislike: 1 })
    expect(legacy).toEqual({
      list: { skipSnapshot: false },
      dislike: { skipSnapshot: false },
    })
    expect(legacy.userApi).toBeUndefined()
    expect(legacy.setting).toBeUndefined()
    expect(legacy.manualVersion).toBeUndefined()
  })
})

describe('opt-in sync server modules: userApi, setting, manualVersion', () => {
  const createMockServerSocket = (clientId = 'client_1') => {
    const closeHandlers: Array<(err: Error) => void> = []
    const peerBroadcastCalls: any[] = []
    const socket: any = {
      userInfo: { name: 'default' },
      keyInfo: { clientId, deviceName: 'Mobile' },
      feature: { list: false, dislike: false, userApi: { skipSnapshot: false }, setting: { skipSnapshot: false }, manualVersion: { skipSnapshot: false } },
      moduleReadys: { list: false, dislike: false, userApi: false, setting: false, manualVersion: false },
      onClose: (cb: (err: Error) => void) => {
        closeHandlers.push(cb)
        return () => {}
      },
      broadcast: (fn: (client: any) => void) => {
        for (const peer of peerBroadcastCalls) fn(peer)
      },
      close: vi.fn(),
      remoteQueueUserApi: {
        user_api_sync_get_md5: vi.fn(),
        user_api_sync_get_data: vi.fn(),
        user_api_sync_set_data: vi.fn(async() => {}),
        user_api_sync_finished: vi.fn(async() => {}),
        onUserApiSyncAction: vi.fn(async() => {}),
      },
      remoteQueueSetting: {
        setting_sync_get_md5: vi.fn(),
        setting_sync_get_data: vi.fn(),
        setting_sync_set_data: vi.fn(async() => {}),
        setting_sync_finished: vi.fn(async() => {}),
        onSettingSyncAction: vi.fn(async() => {}),
      },
      remoteQueueManualVersion: {
        manual_version_sync_get_md5: vi.fn(),
        manual_version_sync_get_data: vi.fn(),
        manual_version_sync_set_data: vi.fn(async() => {}),
        manual_version_sync_finished: vi.fn(async() => {}),
        onManualVersionSyncAction: vi.fn(async() => {}),
      },
    }
    return { socket, peerBroadcastCalls }
  }

  it('userApi:1 syncs bidirectionally by script hash, skips when MD5 matches, and relays live actions', async() => {
    const scriptDesktop = '/**\n * @name DesktopSrc\n */\nconsole.log("desktop")'
    const scriptMobile = '/**\n * @name MobileSrc\n */\nconsole.log("mobile")'
    mockState.userApis.push({
      id: 'user_api_desktop',
      name: 'DesktopSrc',
      description: '',
      allowShowUpdateAlert: true,
      script: scriptDesktop,
    })
    global.lx.appSetting['common.apiSource'] = 'user_api_desktop'

    const mobileSyncData = buildPortableUserApiSyncData(
      [{ id: 'user_api_mobile', name: 'MobileSrc', description: '', allowShowUpdateAlert: true, script: scriptMobile }],
      'user_api_mobile',
      [],
      toMD5,
    )

    const { socket } = createMockServerSocket()
    socket.remoteQueueUserApi.user_api_sync_get_md5.mockResolvedValue(toMD5(JSON.stringify(mobileSyncData)))
    socket.remoteQueueUserApi.user_api_sync_get_data.mockResolvedValue(mobileSyncData)

    await serverUserApi.sync(socket)

    expect(socket.moduleReadys.userApi).toBe(true)
    expect(mockState.userApis).toHaveLength(2)
    expect(socket.remoteQueueUserApi.user_api_sync_set_data).toHaveBeenCalledTimes(1)
    const pushedToClient = socket.remoteQueueUserApi.user_api_sync_set_data.mock.calls[0][0]
    expect(pushedToClient.apis.map((a: any) => a.hash)).toEqual([toMD5(scriptDesktop), toMD5(scriptMobile)].sort((a, b) => a.localeCompare(b)))
    expect(socket.remoteQueueUserApi.user_api_sync_finished).toHaveBeenCalledTimes(1)

    // Fast path when MD5 already matches
    const { socket: socket2 } = createMockServerSocket('client_2')
    socket2.remoteQueueUserApi.user_api_sync_get_md5.mockResolvedValue(toMD5(JSON.stringify(pushedToClient)))
    await serverUserApi.sync(socket2)
    expect(socket2.remoteQueueUserApi.user_api_sync_get_data).not.toHaveBeenCalled()
    expect(socket2.remoteQueueUserApi.user_api_sync_set_data).not.toHaveBeenCalled()
  })

  it('setting:1 fast-paths on matching MD5, pushes portable snapshot on mismatch, and does not echo remote updates', async() => {
    global.lx.appSetting['player.togglePlayMethod'] = 'random'
    const expectedLocal = { version: 1 as const, portable: extractPortableSetting(global.lx.appSetting) }
    const expectedMd5 = toMD5(JSON.stringify(expectedLocal))

    // Matching MD5 fast path
    const { socket: matching } = createMockServerSocket('client_match')
    matching.remoteQueueSetting.setting_sync_get_md5.mockResolvedValue(expectedMd5)
    await serverSetting.sync(matching)
    expect(matching.remoteQueueSetting.setting_sync_set_data).not.toHaveBeenCalled()
    expect(matching.moduleReadys.setting).toBe(true)

    // Mismatched MD5 pushes server portable snapshot
    const { socket } = createMockServerSocket('client_mismatch')
    socket.remoteQueueSetting.setting_sync_get_md5.mockResolvedValue('stale-md5')
    await serverSetting.sync(socket)
    expect(socket.remoteQueueSetting.setting_sync_set_data).toHaveBeenCalledWith(expectedLocal)
    expect(socket.remoteQueueSetting.setting_sync_finished).toHaveBeenCalledTimes(1)

    // Register local broadcaster & verify remote update does NOT echo back to sender
    const wss = { clients: new Set([socket]) } as unknown as LX.Sync.Server.SocketServer
    serverSetting.registerEvent(wss)
    await serverSetting.handler.onSettingSyncAction(socket, {
      action: 'setting_update',
      data: { autoTheme: true, 'player.volume': 0.42 },
    })
    expect(global.lx.appSetting['theme.id']).toBe('auto')
    expect(global.lx.appSetting['player.volume']).toBe(0.42)
    expect(socket.remoteQueueSetting.onSettingSyncAction).not.toHaveBeenCalled()

    // Local (non-remote) change SHOULD broadcast to ready client
    global.lx.event_app.update_config({ 'player.volume': 0.88 })
    expect(socket.remoteQueueSetting.onSettingSyncAction).toHaveBeenCalledWith({
      action: 'setting_update',
      data: { 'player.volume': 0.88 },
    })
    serverSetting.unregisterEvent()
  })

  it('manualVersion:1 merges monotonically by timestamp with sorted keys and pushes updates to renderer', async() => {
    const songNew = makeOnlineSong('wy_new')
    const songOld = makeOnlineSong('wy_old')
    const songRemoteNew = makeOnlineSong('tx_remote_new')

    mockState.dataStore.set('manualVersionPrefs', {
      version: 1,
      records: {
        z_local_newer: { toggleMusicInfo: songNew, updatedAt: 5000 },
      },
    })

    const remoteData = normalizeManualVersionPrefsPayload({
      version: 1,
      records: {
        z_local_newer: { toggleMusicInfo: songOld, updatedAt: 1000 }, // stale -> must NOT overwrite local
        a_remote_added: { toggleMusicInfo: songRemoteNew, updatedAt: 3000 }, // newer -> must be merged
      },
    })

    const { socket } = createMockServerSocket()
    socket.remoteQueueManualVersion.manual_version_sync_get_md5.mockResolvedValue(toMD5(JSON.stringify(remoteData)))
    socket.remoteQueueManualVersion.manual_version_sync_get_data.mockResolvedValue(remoteData)

    await serverManualVersion.sync(socket)

    const saved = mockState.dataStore.get('manualVersionPrefs')
    expect(Object.keys(saved.records)).toEqual(['a_remote_added', 'z_local_newer'])
    expect(saved.records.z_local_newer.toggleMusicInfo.id).toBe('wy_new')
    expect(saved.records.a_remote_added.toggleMusicInfo.id).toBe('tx_remote_new')
    expect(mockState.sendManualVersionPrefsChange).toHaveBeenCalledWith(saved)
    expect(socket.remoteQueueManualVersion.manual_version_sync_set_data).toHaveBeenCalledWith(saved)
    expect(socket.moduleReadys.manualVersion).toBe(true)

    // Verify helper determinism
    const { payload } = mergeManualVersionPrefsPayloads(remoteData, saved)
    expect(toMD5(JSON.stringify(payload))).toBe(toMD5(JSON.stringify(saved)))
  })
})
