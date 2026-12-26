<template>
  <div :class="$style.container">
    <div v-show="!props.listInfo.noItemLabel" ref="dom_list_ref" :class="$style.listContent" class="scroll">
      <ul>
        <li v-for="item in props.listInfo.list" :key="item.id" :class="$style.item">
          <button type="button" :class="$style.itemBtn" @click="toDetail(item)">
            <div :class="$style.image">
              <img
                v-if="item.img && !brokenImages.has(item.img)"
                :class="$style.img"
                alt=""
                loading="lazy"
                decoding="async"
                :src="item.img"
                @error="markImageBroken(item.img)"
              >
              <div v-else :class="$style.placeholder" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="9" />
                  <circle cx="12" cy="12" r="2.5" />
                </svg>
              </div>
            </div>
            <div :class="$style.desc">
              <h4 :title="item.name">{{ item.name }}</h4>
              <div>
                <p :class="$style.author">{{ item.author }}</p>
                <p v-if="item.time" :class="$style.time">{{ item.time }}</p>
                <div :class="$style.songlist_info">
                  <span v-if="item.total != null"><svg-icon name="music" />{{ item.total }}</span>
                  <span v-if="item.play_count != null"><svg-icon name="headphones" />{{ item.play_count }}</span>
                  <span v-if="visibleSource">{{ getSourceName(item.source) }}</span>
                </div>
              </div>
            </div>
          </button>
        </li>
      </ul>
      <div :class="$style.pagination">
        <material-pagination :count="props.listInfo.total" :limit="props.listInfo.limit" :page="props.listInfo.page" @btn-click="togglePage" />
      </div>
    </div>
    <transition enter-active-class="animated fadeIn" leave-active-class="animated fadeOut">
      <div v-show="props.listInfo.noItemLabel" :class="$style.noitem">
        <p v-text="props.listInfo.noItemLabel" />
      </div>
    </transition>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref } from '@common/utils/vueTools'
import { sourceNames } from '@renderer/store'
import type { ListInfo, ListInfoItem } from '@renderer/store/songList/state'
import { useRoute, useRouter } from '@common/utils/vueRouter'


const props = withDefaults(defineProps<{
  listInfo: ListInfo
  visibleSource?: boolean
}>(), {
  visibleSource: false,
})

const router = useRouter()
const route = useRoute()

const dom_list_ref = ref<HTMLElement | null>(null)
const brokenImages = reactive(new Set<string>())

const emit = defineEmits(['toggle-page'])


const togglePage = (page: number) => {
  emit('toggle-page', page)
}

const markImageBroken = (url?: string) => {
  if (url) brokenImages.add(url)
}

const getSourceName = (source: LX.Source) => {
  return (sourceNames.value as Partial<Record<LX.Source, string>>)[source] ?? source
}

const toDetail = (info: ListInfoItem) => {
  void router.push({
    path: '/songList/detail',
    query: {
      source: info.source,
      id: info.id,
      picUrl: info.img,
      fromName: route.name as string,
    },
  })
}

defineExpose({
  scrollTo(top: number) {
    dom_list_ref.value?.scrollTo({
      top,
      // behavior: 'smooth',
    })
  },
  getScrollTop() {
    return dom_list_ref.value?.scrollTop ?? 0
  },
})


</script>


<style lang="less" module>
@import '@renderer/assets/styles/layout.less';
.container {
  overflow: hidden;
  height: 100%;
  display: flex;
  flex-flow: column nowrap;
  position: relative;
}

.listContent {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
  display: flex;
  flex-flow: column nowrap;
  font-size: 14px;
  box-sizing: border-box;
  padding: 16px 20px 0;

  ul {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(240px, 100%), 1fr));
    gap: 14px 16px;
  }
}
.item {
  min-width: 0;
  box-sizing: border-box;
  display: flex;
}
.itemBtn {
  width: 100%;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  text-align: left;
  font: inherit;
  color: inherit;
  padding: 10px;
  border-radius: var(--ui-radius-md);
  border: 1px solid transparent;
  background-color: transparent;
  cursor: pointer;
  transition: transform @transition-fast, background-color @transition-fast, border-color @transition-fast, box-shadow @transition-fast;
  &:hover,
  &:focus-visible {
    transform: translateY(-2px);
    background-color: var(--ui-surface-card);
    border-color: var(--ui-border-subtle);
    box-shadow: var(--ui-shadow-md);
  }
  &:focus-visible {
    border-color: var(--color-primary);
    outline: 2px solid var(--color-primary);
    outline-offset: 2px;
  }
}
.image {
  flex: none;
  width: 36%;
  min-width: 72px;
  max-width: 108px;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--ui-surface-subtle, rgba(128, 128, 128, 0.12));
  background-position: center;
  background-size: cover;
  border-radius: var(--ui-radius-sm);
  overflow: hidden;
  aspect-ratio: 1 / 1;
  box-shadow: var(--ui-shadow-sm);
}
.img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.placeholder {
  color: var(--color-font-label);
  opacity: 0.65;
  display: flex;
  align-items: center;
  justify-content: center;
}

.desc {
  flex: auto;
  min-width: 0;
  padding: 2px 4px 2px 12px;
  overflow: hidden;
  h4 {
    font-size: 13.5px;
    font-weight: 600;
    line-height: 1.4;
    .mixin-ellipsis-2();
  }
}
.songlist_info {
  display: flex;
  flex-flow: row nowrap;
  gap: 15px;
  margin-top: 8px;
  font-size: 12px;
  .mixin-ellipsis-1();
  text-align: left;
  line-height: 1.2;
  // text-indent: 24px;
  color: var(--color-font-label);
  svg {
    margin-right: 2px;
  }
}
.author {
  margin-top: 6px;
  font-size: 12px;
  .mixin-ellipsis-1();
  text-align: left;
  line-height: 1.3;
  // text-indent: 24px;
  color: var(--color-font-label);
}
.time {
  margin-top: 3px;
  font-size: 12px;
  .mixin-ellipsis-1();
  text-align: left;
  line-height: 1.3;
  // text-indent: 24px;
  color: var(--color-font-label);
}
.pagination {
  text-align: center;
  padding: 15px 0;
  // left: 50%;
  // transform: translateX(-50%);
}
.noitem {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
  width: 100%;
  display: flex;
  flex-flow: column nowrap;
  justify-content: center;
  align-items: center;
  // background-color: var(--color-000);

  p {
    font-size: 24px;
    color: var(--color-font-label);
  }
}

</style>
