import { SYNC_CLOSE_CODE } from '@common/constants_sync'
import { toMD5 } from '@common/utils/nodejs'
import { mergePortableUserApiSyncData } from '@common/utils/userApiPortable'
import { getLocalUserApiData, setLocalUserApiData } from '@main/modules/sync/userApiEvent'

let syncingId: string | null = null
const wait = async(time = 1000) => await new Promise((resolve) => setTimeout(resolve, time))

const broadcastOverwrite = async(
  socket: LX.Sync.Server.Socket,
  data: LX.Sync.UserApi.SyncData,
  excludeIds: string[] = [],
) => {
  const action: LX.Sync.UserApi.ActionUserApi = { action: 'user_api_overwrite', data }
  const tasks: Array<Promise<void>> = []
  socket.broadcast((client) => {
    if (excludeIds.includes(client.keyInfo.clientId) || client.userInfo?.name != socket.userInfo.name || !client.moduleReadys?.userApi) return
    tasks.push(client.remoteQueueUserApi.onUserApiSyncAction(action).catch(err => {
      client.close(SYNC_CLOSE_CODE.failed)
      console.log(err.message)
    }))
  })
  if (tasks.length) await Promise.all(tasks)
}

const syncUserApi = async(socket: LX.Sync.Server.Socket) => {
  if (!socket.feature.userApi) throw new Error('userApi feature options not available')
  const [remoteMd5, localData] = await Promise.all([
    socket.remoteQueueUserApi.user_api_sync_get_md5(),
    getLocalUserApiData(),
  ])
  const localMd5 = toMD5(JSON.stringify(localData))
  if (remoteMd5 === localMd5) return

  const remoteData = await socket.remoteQueueUserApi.user_api_sync_get_data()
  const merged = mergePortableUserApiSyncData(localData, remoteData, toMD5)
  const mergedMd5 = toMD5(JSON.stringify(merged))

  if (mergedMd5 !== localMd5) {
    await setLocalUserApiData(merged)
    await broadcastOverwrite(socket, merged, [socket.keyInfo.clientId])
  }
  if (mergedMd5 !== remoteMd5) {
    await socket.remoteQueueUserApi.user_api_sync_set_data(merged)
  }
}

export const sync = async(socket: LX.Sync.Server.Socket) => {
  let disconnected = false
  socket.onClose(() => {
    disconnected = true
    if (syncingId == socket.keyInfo.clientId) syncingId = null
  })

  while (true) {
    if (disconnected) throw new Error('disconnected')
    if (!syncingId) break
    await wait()
  }

  syncingId = socket.keyInfo.clientId
  await syncUserApi(socket).then(async() => {
    await socket.remoteQueueUserApi.user_api_sync_finished()
    socket.moduleReadys.userApi = true
  }).finally(() => {
    syncingId = null
  })
}
