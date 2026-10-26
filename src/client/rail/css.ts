/**
 * The rail's entire DOM footprint: one stylesheet, no node moves.
 *
 * Hiding a row is the only thing the registry rewrite cannot express, and it is
 * expressed here as a single `:has()` rule: a row whose glyph rendered a marker
 * span disappears. Because the marker is rendered by React, the rule is
 * declarative — no observer, no re-parenting, no layout thrash.
 *
 * The settings navigation glyph is the ecosystem's proven technique (see
 * `dsh-better-sidebar/src/client/layout.css:58-75`): the shell has no icon field
 * in the `settings.section` contract, so the marker pass stamps our own row and
 * a pseudo-element paints a masked, `currentColor` glyph over the fallback gear.
 * The mask is a DEDICATED glyph — a panel list, drawn at the settings
 * navigation's own `Icon*OutlineMedium` weight (1.3), not at the rail's 1px —
 * because `dsh-client-ui-settings-general` renders every nav icon beside it as
 * `Icon*OutlineMedium` at `size: 16`, and a 1px glyph in that column read
 * visibly thinner than its neighbours (icons/builtin.tsx owns both artworks).
 */

/** Marker attribute for the settings navigation row (see {@link createSettingsNavMarker}). */
export const SETTINGS_NAV_ATTR = 'data-dsh-panellist-settings-nav'

/**
 * The selector for one rail row, in the ONE place.
 *
 * Both users of it matter equally: the hide rule below needs exactly this shape
 * (a direct child of the panel list), and the self-check has to measure the same
 * thing the rule matches. Two copies drifted apart the moment the shell re-rolled
 * its class hash, so there is one string, and `rail/probe.ts` imports it.
 */
export const PANEL_ROW_SELECTOR = 'nav[class*="_panelList"] > button[class*="_panelRow"]'

/**
 * Row hiding. `hidden` = "hide unless this panel is selected"; `suppressed` =
 * "always hide, it is shown inside a group instead". Both markers are rendered
 * by the glyph wrapper in `registry/rail.ts`.
 *
 * The group-active highlight is NOT here: it belongs to the group unit, whose
 * rule also carries the row's theme token (`groups/groups.css.ts`).
 */
export const HIDE_CSS = `
${PANEL_ROW_SELECTOR}:has([data-dsh-panellist-hidden]),
${PANEL_ROW_SELECTOR}:has([data-dsh-panellist-suppressed]) {
  display: none;
}
`

/**
 * The shell's own "More" row.
 *
 * It is not a `sidebar.panellist` entry — the sidebar renders it next to the
 * rows itself (`span[class*="_moreAnchor"]` wrapping a normal-looking
 * `button[class*="_panelRow"]`, the anchor of the panel menu) — so the registry
 * rewrite cannot reach it: there is no order field to write and no glyph
 * component to swap. What it does have is a place in the panel list's flex
 * column, which is what the two rules below exploit.
 *
 * Deliberately NOT `button[aria-haspopup="menu"]`: this plugin's own group rows
 * set that attribute too (`groups/Row.tsx`), and the sidebar's class hash is
 * already the contract every other selector here uses.
 */
export const MORE_ANCHOR_SELECTOR = 'nav[class*="_panelList"] > span[class*="_moreAnchor"]'

/** Where the More row sits in the managed sequence, as the plan sees it. */
export interface ShellMorePlacement {
  /** How many managed rows precede the More row in the sequence. */
  before: number
  /** How many managed rows there are in total. */
  total: number
  /** `false` = the row is hidden; the position rules are inert then. */
  hidden: boolean
}

/**
 * Position and visibility for {@link MORE_ANCHOR_SELECTOR}.
 *
 * Flex `order` is the only lever that moves a node we did not render. The
 * three-value scheme keeps it to one extra rule: every managed row keeps the
 * default `0`, the More anchor takes `1`, and the rows that must follow it take
 * `2`. DOM order among the managed rows already equals the plan order (the
 * registry rewrite puts it there), so "the last `total - before - 1` rows"
 * is exactly a `:nth-child()` tail of the panel list — the anchor itself is the
 * last child and sits outside that range.
 *
 * What this cannot do is tab order: the keyboard still walks the DOM, so a More
 * row moved upwards is reached in its original place (README §2.12).
 */
export function shellMoreCss(placement: ShellMorePlacement | null): string {
  if (placement === null) return ''
  const rules: string[] = []
  if (placement.hidden) {
    rules.push(`${MORE_ANCHOR_SELECTOR} {\n  display: none;\n}`)
  }
  const following = placement.total - placement.before - 1
  if (following > 0) {
    rules.push(`${MORE_ANCHOR_SELECTOR} {\n  order: 1;\n}`)
    rules.push(`nav[class*="_panelList"] > button[class*="_panelRow"]:nth-child(n + ${placement.before + 1}) {\n  order: 2;\n}`)
  }
  if (rules.length === 0) return ''
  return `\n${rules.join('\n\n')}\n`
}

/** The settings navigation row's own glyph, painted as a currentColor mask. */
export function settingsNavCss(dataUri: string): string {
  return `
[role="dialog"] nav button[${SETTINGS_NAV_ATTR}] > svg:first-child {
  display: none;
}

[role="dialog"] nav button[${SETTINGS_NAV_ATTR}]::before {
  content: '';
  flex: none;
  width: 16px;
  height: 16px;
  background: currentColor;
  -webkit-mask: url("${dataUri}") center / contain no-repeat;
  mask: url("${dataUri}") center / contain no-repeat;
}
`
}

/**
 * Keep the marker on the settings navigation button whose visible text is our
 * own localized section label.
 *
 * Matching by text is the only option the shell leaves open: it projects only
 * `id`, `order` and `label` from a `settings.section` registration and picks the
 * glyph from a closed list of built-in ids. The pass only ever marks our own
 * row, removes the marker on disposal, and reports failure through the
 * self-check instead of throwing.
 *
 * @param label - the section's live, locale-aware label.
 * @returns a disposer that disconnects the observer and clears every marker.
 */
export function createSettingsNavMarker(label: () => string): () => void {
  if (typeof document === 'undefined') return () => {}
  let disposed = false

  const sync = (): void => {
    if (disposed) return
    const current = label().trim()
    for (const button of document.querySelectorAll<HTMLElement>(`[role="dialog"] nav button`)) {
      if (current.length > 0 && button.textContent?.trim() === current) button.setAttribute(SETTINGS_NAV_ATTR, '')
      else button.removeAttribute(SETTINGS_NAV_ATTR)
    }
  }

  sync()
  const observer = new MutationObserver(sync)
  observer.observe(document.body, { childList: true, subtree: true, characterData: true })

  return () => {
    disposed = true
    observer.disconnect()
    for (const element of document.querySelectorAll(`[${SETTINGS_NAV_ATTR}]`)) {
      element.removeAttribute(SETTINGS_NAV_ATTR)
    }
  }
}
