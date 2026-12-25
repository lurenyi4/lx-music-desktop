import { sync as listSync } from './list'
import { sync as dislikeSync } from './dislike'
import * as userApiSync from './userApi'
import * as settingSync from './setting'
import * as manualVersionSync from './manualVersion'

export const callObj = Object.assign({},
  listSync.handler,
  dislikeSync.handler,
  userApiSync.handler,
  settingSync.handler,
  manualVersionSync.handler,
)

export const modules = {
  list: listSync,
  dislike: dislikeSync,
  userApi: userApiSync,
  setting: settingSync,
  manualVersion: manualVersionSync,
}


export { ListManage } from './list'

export { DislikeManage } from './dislike'

export const featureVersion = {
  list: 1,
  dislike: 1,
  userApi: 1,
  setting: 1,
  manualVersion: 1,
} as const
