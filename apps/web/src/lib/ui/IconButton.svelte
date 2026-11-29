<script lang="ts">
  /**
   * An icon-only control that is never label-less (R1.2): `aria-label` for
   * assistive tech, a tooltip for the eyes — shown on hover and on keyboard
   * focus alike. With `showLabel` the text sits beside the icon and the
   * tooltip is dropped (it would only repeat the label).
   *
   * Its box and glyph are the size scale's (`navigation-shaping` N6):
   * `--ed-size-control` and `--ed-size-icon`, which grow under a coarse
   * pointer. A host that is a strip-height row narrows the control for its
   * subtree (`--ed-size-strip-control`), and a toolbar too narrow for full
   * widths sets `--ed-control-width`; nothing here knows which bar it is in.
   * `fixed` takes a button off the scale — the floating bars, whose look is
   * the same at every pointer.
   */
  import type { LucideIcon } from '@lucide/svelte'
  import type { HTMLButtonAttributes } from 'svelte/elements'
  import { melt } from '@melt-ui/svelte'
  import Tooltip from './Tooltip.svelte'
  import type { Placement } from './placement.js'

  interface Props extends HTMLButtonAttributes {
    label: string
    icon: LucideIcon
    placement?: Placement
    showLabel?: boolean
    /** `md`: a glyph 2px larger in the same box. */
    size?: 'sm' | 'md'
    /** Off the size scale: a 16px (`md`: 18px) glyph in a padded box, whatever the pointer. */
    fixed?: boolean
    /** Toggle buttons: rendered as `aria-pressed`. */
    pressed?: boolean
    testid?: string
    /** Classes for the glyph itself (the sync icon's unlayered `ed-sync-icon`). */
    iconClass?: string
    /**
     * False when the control carries a richer hover surface of its own (the
     * sync icon's popover): no tooltip, the `aria-label` alone names it.
     */
    tooltip?: boolean
    /** The tooltip's text when it says more than the name (a command's key: "Bold · Ctrl+B"). Default: `label`. */
    hint?: string
    /**
     * Where the tooltip is drawn, as an ancestor selector (`Tooltip`'s
     * `portal`): out of a scrolling, masked row that would clip it.
     */
    tooltipPortal?: string
  }

  let {
    label,
    icon: Icon,
    placement = 'bottom',
    showLabel = false,
    size = 'sm',
    fixed = false,
    pressed,
    testid,
    iconClass,
    tooltip = true,
    hint,
    tooltipPortal,
    class: klass = '',
    ...rest
  }: Props = $props()

  const base =
    'inline-flex shrink-0 items-center gap-1.5 rounded text-base-content/70 hover:bg-base-200 hover:text-base-content focus-visible:outline-2 focus-visible:outline-primary disabled:pointer-events-none disabled:opacity-40'
  const box = $derived(
    fixed
      ? size === 'sm'
        ? 'p-1'
        : 'p-1.5'
      : `min-h-ed-control min-w-[var(--ed-control-width,var(--ed-size-control))] ${showLabel ? 'px-1.5' : 'justify-center'}`
  )
  const cls = $derived(`${base} ${box} ${pressed ? 'bg-base-200 text-base-content' : ''} ${klass}`)
  /** The glyph's attribute size; on the scale the class below decides. */
  const px = $derived(size === 'sm' ? 16 : 18)
  const glyph = $derived(
    `${fixed ? '' : size === 'sm' ? 'size-ed-icon shrink-0' : 'size-[calc(var(--ed-size-icon)+2px)] shrink-0'} ${iconClass ?? ''}`
  )
</script>

{#if showLabel}
  <button type="button" aria-pressed={pressed} data-testid={testid} class={cls} {...rest}>
    <Icon size={px} strokeWidth={1.75} aria-hidden="true" class={glyph} />
    <span class="text-xs">{label}</span>
  </button>
{:else if !tooltip}
  <button type="button" aria-label={label} aria-pressed={pressed} data-testid={testid} class={cls} {...rest}>
    <Icon size={px} strokeWidth={1.75} aria-hidden="true" class={glyph} />
  </button>
{:else}
  <Tooltip text={hint ?? label} {placement} portal={tooltipPortal}>
    {#snippet children(trigger)}
      <button
        use:melt={trigger}
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        data-testid={testid}
        class={cls}
        {...rest}
      >
        <Icon size={px} strokeWidth={1.75} aria-hidden="true" class={glyph} />
      </button>
    {/snippet}
  </Tooltip>
{/if}
