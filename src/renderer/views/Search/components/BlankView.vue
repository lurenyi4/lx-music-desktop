<template>
  <transition enter-active-class="animated-fast fadeIn" leave-active-class="animated-fast fadeOut">
    <div v-show="props.visible" :class="$style.noitem">
      <div v-if="appSetting['search.isShowHotSearch'] || (appSetting['search.isShowHistorySearch'] && historyList.length)" class="scroll" :class="$style.noitemListContainer">
        <dl v-if="appSetting['search.isShowHotSearch']" :class="[$style.noitemList, $style.noitemHotSearchList]">
          <dt :class="$style.noitemListTitle">{{ $t('search__hot_search') }}</dt>
          <dd v-for="(item, index) in hotSearchList" :key="index" :class="$style.chipWrap">
            <button type="button" :class="$style.noitemListItem" @click="handleSearch(item)">{{ item }}</button>
          </dd>
        </dl>
        <dl v-if="appSetting['search.isShowHistorySearch'] && historyList.length" :class="$style.noitemList">
          <dt :class="$style.noitemListTitle">
            <span>{{ $t('history_search') }}</span>
            <button type="button" :class="$style.historyClearBtn" :aria-label="$t('history_clear')" @click="clearHistoryList">
              <svg version="1.1" xmlns="http://www.w3.org/2000/svg" xlink="http://www.w3.org/1999/xlink" height="100%" viewBox="0 0 512 512" space="preserve" aria-hidden="true">
                <use xlink:href="#icon-eraser" />
              </svg>
            </button>
          </dt>
          <dd
            v-for="(item, index) in historyList"
            :key="index + item"
            :class="[$style.chipWrap, $style.historyChip]"
            :data-tip="$t('history_remove')"
            @contextmenu.prevent="removeHistoryWord(index)"
          >
            <button type="button" :class="$style.historyItemBtn" @click="handleSearch(item)">{{ item }}</button>
            <button
              type="button"
              :class="$style.historyDeleteBtn"
              :aria-label="$t('history_remove_item', { name: item })"
              @click="removeHistoryWord(index)"
            >
              <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </dd>
        </dl>
      </div>
      <div v-else :class="$style.noitem_label">
        <p>{{ $t('search__welcome') }}</p>
      </div>
    </div>
  </transition>
</template>

<script setup>
import { watch, shallowRef } from '@common/utils/vueTools'
import { historyList } from '@renderer/store/search/state'
import { getHistoryList, removeHistoryWord, clearHistoryList } from '@renderer/store/search/action'
import { getList } from '@renderer/store/hotSearch'
import { getLiveYtmContextKey, isYtmAggregateSearchEnabled } from '@renderer/utils/musicSdk/ytm/runtimeContext'
import { appSetting } from '@renderer/store/setting'
import { useRouter } from '@common/utils/vueRouter'

const props = defineProps({
  visible: Boolean,
  source: {
    type: String,
    required: true,
  },
})

const hotSearchList = shallowRef([])

if (appSetting['search.isShowHotSearch']) {
  let loadSeq = 0
  const loadHotSearch = (source) => {
    const seq = ++loadSeq
    void getList(source).then(list => {
      if (seq !== loadSeq || !props.visible || source != props.source) return
      hotSearchList.value = list
    }).catch(() => {
      if (seq !== loadSeq || !props.visible || source != props.source) return
      hotSearchList.value = []
    })
  }

  watch(
    () => props.visible
      ? `${props.source}|${(props.source === 'ytm' || props.source === 'all') ? `${isYtmAggregateSearchEnabled() ? 1 : 0}:${getLiveYtmContextKey()}` : ''}`
      : '',
    (key) => {
      if (!key) {
        loadSeq++
        return
      }
      loadHotSearch(props.source)
    },
    { immediate: true },
  )
}

if (appSetting['search.isShowHistorySearch']) {
  void getHistoryList()
}

const router = useRouter()
const handleSearch = (text) => {
  void router.replace({
    path: '/search',
    query: {
      text,
    },
  })
}

</script>

<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.noitem {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
  width: 100%;
  overflow: hidden;
  display: flex;
  flex-flow: column nowrap;
  // justify-content: center;
}
.noitemListContainer {
  padding: 3% 15px 15px;
  // margin-top: -20px;
  min-height: 250px;
  max-height: 94.7%;
}
.noitemList {
  +.noitemList {
    margin-top: 15px;
  }
}
.noitemHotSearchList {
  min-height: 106px;
}
.noitemListTitle {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--color-font);
  padding: 5px 5px 8px;
  font-size: 14px;
}
.chipWrap {
  display: inline-flex;
  vertical-align: top;
  margin: 3px 5px;
}
.noitemListItem {
  display: inline-block;
  border: none;
  font-family: inherit;
  background-color: var(--color-button-background);
  padding: 7px 10px;
  border-radius: @radius-progress-border;
  transition: background-color @transition-normal;
  cursor: pointer;
  color: var(--color-button-font);
  .mixin-ellipsis-1();
  max-width: 150px;
  font-size: 13px;
  line-height: 1.2;
  &:hover {
    background-color: var(--color-button-background-hover);
  }
  &:active {
    background-color: var(--color-button-background-active);
  }
  &:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 2px;
  }
}
.historyChip {
  align-items: center;
  max-width: 176px;
  border-radius: @radius-progress-border;
  background-color: var(--color-button-background);
  transition: background-color @transition-normal;
  &:hover {
    background-color: var(--color-button-background-hover);
  }
  &:hover .historyDeleteBtn,
  &:focus-within .historyDeleteBtn {
    opacity: .75;
  }
}
.historyItemBtn {
  flex: 1 1 auto;
  min-width: 0;
  border: none;
  background: transparent;
  padding: 7px 4px 7px 10px;
  border-radius: @radius-progress-border 0 0 @radius-progress-border;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.2;
  color: var(--color-button-font);
  cursor: pointer;
  text-align: left;
  .mixin-ellipsis-1();
  &:active {
    background-color: var(--color-button-background-active);
  }
  &:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: -2px;
  }
}
.historyDeleteBtn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  margin-right: 4px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--color-button-font);
  cursor: pointer;
  opacity: 0;
  transition: opacity @transition-fast, background-color @transition-fast, color @transition-fast;
  &:hover,
  &:focus-visible {
    opacity: 1 !important;
    background-color: var(--ui-surface-active);
    color: var(--color-primary);
  }
  &:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 1px;
  }
}
.historyClearBtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 3px 5px;
  margin-left: 4px;
  border: none;
  border-radius: var(--ui-radius-sm);
  background: transparent;
  color: var(--color-font-label);
  cursor: pointer;
  transition: @transition-normal;
  transition-property: color, opacity, background-color;
  opacity: .45;
  &:hover,
  &:focus-visible {
    color: var(--color-primary-font-hover);
    background-color: var(--ui-surface-hover);
    opacity: 1;
  }
  &:active {
    color: var(--color-primary-font-active);
    opacity: 1;
  }
  &:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 1px;
  }
  svg {
    display: block;
    width: 15px;
    height: 15px;
  }
}

.noitem_label {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  p {
    font-size: 24px;
    color: var(--color-font-label);
    text-align: center;
  }
}
</style>
