<script lang="ts">
  /**
   * A folder's or a note's star (`navigation-shaping` N3): in the favourites
   * or not, and one press changes it. One control for every surface that
   * lists folders and notes — the folder browser's cards and the navigator's
   * one-folder list — so it is named and behaves the same on both.
   *
   * A control BESIDE the entry's own button, never inside it. Shown while the
   * entry is under the pointer or holds the focus, always once it is on, and
   * always where the pointer is a finger (nothing hovers there). The entry
   * that hosts it is the `group/card` element.
   */
  import { Star } from '@lucide/svelte'
  import { LL } from '@ohhi/i18n/i18n-svelte'
  import IconButton from '../ui/IconButton.svelte'

  interface Props {
    /** What the entry is called — the star is named for it. */
    name: string
    on: boolean
    testid: string
    onToggle: () => void
    /** Where the host puts it (an absolute corner, or in the row's flow). */
    class?: string
  }

  let { name, on, testid, onToggle, class: klass = '' }: Props = $props()
</script>

<span
  class="{klass} transition-opacity
    {on ? '' : 'opacity-0 group-focus-within/card:opacity-100 group-hover/card:opacity-100 pointer-coarse:opacity-100'}"
>
  <IconButton
    label={on ? $LL.web.favourites.remove_named({ name }) : $LL.web.favourites.add_named({ name })}
    icon={Star}
    iconClass={on ? 'fill-current' : ''}
    pressed={on}
    {testid}
    onclick={onToggle}
  />
</span>
