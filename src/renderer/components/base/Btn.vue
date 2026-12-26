<template>
  <button
    :class="[
      $style.btn,
      variant !== 'default' ? $style[variant] : null,
      { [$style.min]: min || size === 'sm', [$style.outline]: outline },
    ]"
    :disabled="disabled"
  >
    <slot />
  </button>
</template>

<script>
export default {
  props: {
    min: {
      type: Boolean,
      default: false,
    },
    size: {
      type: String,
      default: 'md',
      validator(value) {
        return ['sm', 'md'].includes(value)
      },
    },
    variant: {
      type: String,
      default: 'default',
      validator(value) {
        return ['default', 'primary', 'ghost', 'danger', 'text'].includes(value)
      },
    },
    outline: {
      type: Boolean,
      default: false,
    },
    disabled: {
      type: Boolean,
      default: false,
    },
  },
}
</script>


<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.btn {
  display: inline-block;
  border: none;
  border-radius: var(--ui-radius-pill);
  cursor: pointer;
  padding: 7px 16px;
  color: var(--color-button-font);
  outline: none;
  font-weight: 500;
  transition: background-color @transition-fast, color @transition-fast, opacity @transition-fast;
  background-color: var(--color-button-background);
  font-size: var(--ui-font-md, 13px);
  line-height: 1.2;
  vertical-align: middle;
  &[disabled] {
    opacity: .4;
    cursor: default;
  }

  &.outline {
    background-color: transparent;
    box-shadow: inset 0 0 0 1px var(--ui-border-subtle);
  }

  &:hover:not([disabled]) {
    background-color: var(--color-button-background-hover);
  }
  &:active:not([disabled]) {
    background-color: var(--color-button-background-active);
  }
  &:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 2px;
  }

  &.primary {
    background-color: var(--color-primary);
    color: var(--ui-on-primary, #fff);

    &:hover:not([disabled]) {
      background-color: var(--ui-primary-hover-bg, var(--color-primary-dark-100));
    }
    &:active:not([disabled]) {
      background-color: var(--color-primary-dark-200);
    }
  }

  &.ghost {
    background-color: transparent;
    color: var(--color-font);
    box-shadow: inset 0 0 0 1px var(--ui-border-strong);

    &:hover:not([disabled]) {
      background-color: var(--ui-surface-hover);
    }
    &:active:not([disabled]) {
      background-color: var(--ui-surface-active);
    }
  }

  &.danger {
    background-color: var(--ui-danger, @red-700);
    color: var(--ui-on-danger, #fff);

    &:hover:not([disabled]) {
      background-color: var(--ui-danger-hover, @red-800);
    }
    &:active:not([disabled]) {
      background-color: var(--ui-danger-active, @red-900);
    }
  }

  &.text {
    background-color: transparent;
    color: var(--color-button-font);

    &:hover:not([disabled]) {
      background-color: var(--ui-surface-hover);
    }
    &:active:not([disabled]) {
      background-color: var(--ui-surface-active);
    }
  }
}

.min {
  padding: 4px 11px;
  font-size: var(--ui-font-sm, 12px);
}

</style>
