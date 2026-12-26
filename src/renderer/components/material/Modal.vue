<template>
  <teleport :to="teleport">
    <div v-if="showModal" ref="dom_container" :class="$style.container">
      <transition :enter-active-class="backdropInClass" :leave-active-class="backdropOutClass">
        <div v-show="showContent" :class="[$style.modal, {[$style.filter]: filter}]" @click="bgClose && close()">
          <transition :enter-active-class="enterActiveClass" :leave-active-class="leaveActiveClass" @after-enter="$emit('after-enter', $event)" @after-leave="handleAfterLeave">
            <div
              v-show="showContent"
              ref="dom_content"
              :class="$style.content"
              :style="contentStyle"
              role="dialog"
              aria-modal="true"
              tabindex="-1"
              @click.stop
            >
              <header :class="$style.header">
                <button v-if="closeBtn" ref="dom_closeBtn" type="button" :aria-label="closeLabel" @click="close">
                  <svg aria-hidden="true" version="1.1" xmlns="http://www.w3.org/2000/svg" xlink="http://www.w3.org/1999/xlink" height="100%" viewBox="0 0 212.982 212.982" space="preserve">
                    <use xlink:href="#icon-delete" />
                  </svg>
                </button>
              </header>
              <slot />
            </div>
          </transition>
        </div>
      </transition>
    </div>
  </teleport>
</template>

<script>
import { getRandom } from '@common/utils/common'
import { computed, nextTick } from '@common/utils/vueTools'
import { appSetting } from '@renderer/store/setting'
import { useI18n } from '@renderer/plugins/i18n'

let modalCount = 0
const openModalStack = []
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(', ')

const isEditableElement = el => {
  if (!el || typeof el.tagName !== 'string') return false
  const tagName = el.tagName
  return tagName === 'INPUT' || tagName === 'TEXTAREA' || Boolean(el.isContentEditable)
}

export default {
  props: {
    show: {
      type: Boolean,
      default: false,
    },
    closeBtn: {
      type: Boolean,
      default: true,
    },
    bgClose: {
      type: Boolean,
      default: false,
    },
    teleport: {
      type: String,
      default: '#root',
    },
    maxWidth: {
      type: String,
      default: '76%',
    },
    minWidth: {
      type: String,
      default: '280px',
    },
    maxHeight: {
      type: String,
      default: '76%',
    },
    width: {
      type: String,
      default: 'auto',
    },
    height: {
      type: String,
      default: 'auto',
    },
  },
  emits: ['after-enter', 'after-leave', 'close'],
  setup() {
    const t = useI18n()
    const closeLabel = computed(() => t('close'))
    return {
      closeLabel,
    }
  },
  data() {
    return {
      animates: [
        [['jackInTheBox', 'flipInX', 'flipInY', 'lightSpeedIn'], ['flipOutX', 'flipOutY', 'lightSpeedOut']],
        // [['jackInTheBox', 'lightSpeedIn'], ['lightSpeedOut']],
        [['rotateInDownLeft', 'rotateInDownRight', 'rotateInUpLeft', 'rotateInUpRight'], ['rotateOutDownLeft', 'rotateOutDownRight', 'rotateOutUpLeft', 'rotateOutUpRight']],
        [['jackInTheBox', 'zoomInDown', 'zoomInUp'], ['zoomOutDown', 'zoomOutUp']],
        [['slideInDown', 'slideInLeft', 'slideInRight', 'slideInUp'], ['slideOutDown', 'slideOutLeft', 'slideOutRight', 'slideOutUp']],

        // ['flipInX', 'flipOutX'],
        // ['flipInY', 'flipOutY'],
        // ['lightSpeedIn', 'lightSpeedOut'],
        // ['rotateInDownLeft', 'rotateOutDownLeft'],
        // ['rotateInDownRight', 'rotateOutDownRight'],
        // ['rotateInUpLeft', 'rotateOutUpLeft'],
        // ['rotateInUpRight', 'rotateOutUpRight'],
        // // ['rollIn', 'rollOut'],
        // // ['zoomIn', 'zoomOut'],
        // ['zoomInDown', 'zoomOutDown'],
        // // ['zoomInLeft', 'zoomOutLeft'],
        // // ['zoomInRight', 'zoomOutRight'],
        // ['zoomInUp', 'zoomOutUp'],
        // ['slideInDown', 'slideOutDown'],
        // ['slideInLeft', 'slideOutLeft'],
        // ['slideInRight', 'slideOutRight'],
        // ['slideInUp', 'slideOutUp'],
        // // ['jackInTheBox', 'hinge'],
      ],
      // animateIn: [
      //   'flipInX',
      //   'flipInY',
      //   // 'fadeIn',
      //   // 'bounceIn',
      //   'lightSpeedIn',
      //   'rotateInDownLeft',
      //   'rotateInDownRight',
      //   'rotateInUpLeft',
      //   'rotateInUpRight',
      //   'rollIn',
      //   'zoomIn',
      //   'zoomInDown',
      //   'zoomInLeft',
      //   'zoomInRight',
      //   'zoomInUp',
      //   'slideInDown',
      //   'slideInLeft',
      //   'slideInRight',
      //   'slideInUp',
      //   'jackInTheBox',
      // ],
      // animateOut: [
      //   'flipOutX',
      //   'flipOutY',
      //   // 'fadeOut',
      //   // 'bounceOut',
      //   'lightSpeedOut',
      //   'rotateOutDownLeft',
      //   'rotateOutDownRight',
      //   'rotateOutUpLeft',
      //   'rotateOutUpRight',
      //   'rollOut',
      //   'zoomOut',
      //   'zoomOutDown',
      //   'zoomOutLeft',
      //   'zoomOutRight',
      //   'zoomOutUp',
      //   'slideOutDown',
      //   'slideOutLeft',
      //   'slideOutRight',
      //   'slideOutUp',
      //   'hinge',
      // ],
      inClass: '',
      outClass: '',
      showModal: false,
      showContent: false,
      modalCount: false,
      isModalCounted: false,
      isAddedClass: false,
      keydownHandler: null,
      docKeydownHandler: null,
      prevFocusEl: null,
      // ai: 0,
    }
  },
  computed: {
    contentStyle() {
      return {
        maxWidth: this.maxWidth,
        minWidth: this.minWidth,
        width: this.width,
        height: this.height,
        maxHeight: this.maxHeight,
      }
    },
    filter() {
      return this.teleport == '#root' || this.modalCount > 1
    },
    enterActiveClass() {
      return this.inClass || this.$style.modalIn
    },
    leaveActiveClass() {
      return this.outClass || this.$style.modalOut
    },
    backdropInClass() {
      return this.inClass ? 'animated fadeIn' : this.$style.backdropIn
    },
    backdropOutClass() {
      return this.outClass ? 'animated fadeOut' : this.$style.backdropOut
    },
  },
  watch: {
    show(val) {
      this.handleShowChange(val)
    },
  },
  mounted() {
    if (this.show) this.handleShowChange(true)
    this.setRandomAnimation()
  },
  beforeUnmount() {
    if (this.isModalCounted) {
      this.isModalCounted = false
      if (modalCount > 0) modalCount--
    }
    this.unbindFocusManagement()
    this.removeClass()
    this.restoreFocus()
  },
  methods: {
    handleShowChange(val) {
      if (val) {
        // const dom = document.getElementById(this.teleport)
        // if (dom) {
        //   // dom.t
        // }
        this.setRandomAnimation()
        if (!this.isModalCounted) {
          this.isModalCounted = true
          this.modalCount = ++modalCount
        }
        if (!this.keydownHandler) {
          this.prevFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null
          this.bindFocusManagement()
        }
        this.showModal = true
        void nextTick(() => {
          if (!this.show) this.showModal = false
          if (!this.show || !this.$refs.dom_container) return
          const node = this.$refs.dom_container.parentNode
          if (!node.classList.contains('show-modal')) {
            node.classList.add('show-modal')
            this.isAddedClass = true
          }
          this.showContent = true
          void nextTick(() => {
            this.focusInitialElement()
          })
        })
      } else {
        if (this.isModalCounted) {
          this.isModalCounted = false
          if (modalCount > 0) this.modalCount = --modalCount
        }
        this.unbindFocusManagement()
        this.removeClass()
        this.showContent = false
        this.restoreFocus()
      }
    },
    bindFocusManagement() {
      if (!openModalStack.includes(this)) openModalStack.push(this)
      if (!this.keydownHandler) {
        this.keydownHandler = event => { this.handleKeydown(event) }
        this.docKeydownHandler = event => {
          if (event.target === document) this.handleKeydown(event)
        }
        // Listen on documentElement in bubble phase so inner widgets (Menu, Selection)
        // handle Escape first, while Modal still runs before keyBind's document bubble listener.
        document.documentElement.addEventListener('keydown', this.keydownHandler)
        document.addEventListener('keydown', this.docKeydownHandler)
      }
    },
    unbindFocusManagement() {
      const idx = openModalStack.indexOf(this)
      if (idx !== -1) openModalStack.splice(idx, 1)
      if (this.keydownHandler) {
        document.documentElement.removeEventListener('keydown', this.keydownHandler)
        this.keydownHandler = null
      }
      if (this.docKeydownHandler) {
        document.removeEventListener('keydown', this.docKeydownHandler)
        this.docKeydownHandler = null
      }
    },
    getFocusableElements() {
      const container = this.$refs.dom_content
      if (!container) return []
      return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(el => {
        if (el.hidden) return false
        if (el.closest('[hidden], [aria-hidden="true"]')) return false
        const style = window.getComputedStyle(el)
        if (style.display === 'none' || style.visibility === 'hidden') return false
        let parent = el.parentElement
        while (parent && parent !== container) {
          if (parent.style.display === 'none' || window.getComputedStyle(parent).display === 'none') return false
          parent = parent.parentElement
        }
        return true
      })
    },
    focusInitialElement() {
      if (!this.show || !this.showContent) return
      const container = this.$refs.dom_content
      if (!container) return
      if (container.contains(document.activeElement)) return
      const focusables = this.getFocusableElements()
      const autoFocusEl = focusables.find(el => el.hasAttribute('autofocus'))
      const target = autoFocusEl || focusables[0] || this.$refs.dom_closeBtn || container
      target.focus({ preventScroll: true })
    },
    restoreFocus() {
      const target = this.prevFocusEl
      this.prevFocusEl = null
      if (!target?.isConnected) return
      const topModal = openModalStack[openModalStack.length - 1]
      if (topModal?.$refs.dom_content && !topModal.$refs.dom_content.contains(target)) return
      target.focus({ preventScroll: true })
    },
    handleKeydown(event) {
      if (!this.show || openModalStack[openModalStack.length - 1] !== this) return

      if (event.key === 'Escape') {
        if (event.repeat || event.defaultPrevented || event.lx_handled || window.lx?.isEditingHotKey) return
        const target = event.target
        const active = document.activeElement
        if (isEditableElement(target) || isEditableElement(active)) {
          // Let useEventListener clear/blur <input>; for <textarea>/contenteditable,
          // mark lx_handled so fullscreen is not exited while editing inside a modal.
          const isInput = target?.tagName === 'INPUT' || active?.tagName === 'INPUT'
          if (!isInput) event.lx_handled = true
          return
        }
        if (document.querySelector('[role="menu"][aria-hidden="false"], .pcr-app.visible')) {
          event.lx_handled = true
          return
        }
        if (this.bgClose || this.closeBtn) {
          event.lx_handled = true
          event.preventDefault()
          event.stopPropagation()
          this.close()
        }
        return
      }

      if (event.key === 'Tab') {
        const container = this.$refs.dom_content
        if (!container) return
        if (document.activeElement?.closest?.('[role="menu"][aria-hidden="false"]')) return
        const focusables = this.getFocusableElements()
        if (!focusables.length) {
          event.preventDefault()
          container.focus({ preventScroll: true })
          return
        }
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        const active = document.activeElement
        if (!container.contains(active)) {
          event.preventDefault()
          ;(event.shiftKey ? last : first).focus({ preventScroll: true })
        } else if (event.shiftKey) {
          if (active === first || active === container) {
            event.preventDefault()
            last.focus({ preventScroll: true })
          }
        } else if (active === last) {
          event.preventDefault()
          first.focus({ preventScroll: true })
        }
      }
    },
    removeClass() {
      if (!this.isAddedClass) return
      this.$refs.dom_container?.parentNode?.classList.remove('show-modal')
      this.isAddedClass = false
    },
    setRandomAnimation() {
      if (appSetting['common.randomAnimate']) {
        const [animIn, animOut] = this.animates[getRandom(0, this.animates.length)]
        // const [animIn, animOut] = this.animates[this.ai]
        // if (++this.ai >= this.animates.length) this.ai = 0
        // console.log(animIn, animOut)
        // this.inClass = 'animated ' + animIn
        // this.outClass = 'animated ' + animOut
        this.inClass = 'animated ' + animIn[getRandom(0, animIn.length)]
        this.outClass = 'animated ' + animOut[getRandom(0, animOut.length)]
      } else {
        this.inClass = ''
        this.outClass = ''
      }
    },
    close() {
      this.$emit('close')
    },
    handleAfterLeave(event) {
      this.$emit('after-leave', event)
      if (!this.show) this.showModal = false
    },
  },
}
</script>


<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

@keyframes modalBackdropFadeIn {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes modalBackdropFadeOut {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}

@keyframes modalFadeScaleIn {
  from {
    opacity: 0;
    transform: scale(0.96) translateY(4px);
  }
  to {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}

@keyframes modalFadeScaleOut {
  from {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
  to {
    opacity: 0;
    transform: scale(0.96) translateY(4px);
  }
}

.backdropIn {
  animation: modalBackdropFadeIn 0.2s ease both;
}

.backdropOut {
  animation: modalBackdropFadeOut 0.18s ease both;
}

.modalIn {
  animation: modalFadeScaleIn 0.2s cubic-bezier(0.2, 0, 0, 1) both;
}

.modalOut {
  animation: modalFadeScaleOut 0.18s cubic-bezier(0.2, 0, 0, 1) both;
}

.container {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  z-index: 99;
}

.modal {
  width: 100%;
  height: 100%;
  // background-color: rgba(0, 0, 0, .2);
  // background-color: rgba(255, 255, 255, .6);
  // background-color: var(--color-primary-light-600-alpha-900);
  // backdrop-filter: blur(4px);
  // backdrop-filter: grayscale(70%);
  display: grid;
  align-items: center;
  justify-items: center;
  // will-change: transform;

  &.filter {
    backdrop-filter: blur(8px) saturate(1.1);
    background-color: rgba(0, 0, 0, 0.24);
  }
}

.content {
  position: relative;
  border-radius: var(--ui-radius-lg);
  border: 1px solid var(--ui-border-subtle);
  box-shadow: var(--ui-shadow-lg);
  overflow: hidden;
  min-width: 240px;
  display: flex;
  flex-flow: column nowrap;
  z-index: 100;
  background-color: var(--color-content-background);
  &:focus {
    outline: none;
  }
}

.header {
  flex: none;
  background-color: transparent;
  border-bottom: 1px solid var(--ui-border-subtle);
  display: flex;
  align-items: center;
  justify-content: flex-end;
  height: 30px;
  padding: 0 6px;
  box-sizing: border-box;

  button {
    border: none;
    cursor: pointer;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    padding: 5px;
    box-sizing: border-box;
    background-color: transparent;
    color: var(--color-font-label);
    outline: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: background-color @transition-fast, color @transition-fast;
    line-height: 0;

    svg {
      height: 10px;
      width: 10px;
    }

    &:hover {
      background-color: var(--ui-surface-hover);
      color: var(--color-font);
    }
    &:active {
      background-color: var(--ui-surface-active);
    }
    &:focus-visible {
      outline: 2px solid var(--color-primary);
      outline-offset: 2px;
    }
  }
}

</style>
