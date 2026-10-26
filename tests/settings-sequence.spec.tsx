/**
 * Sequence editor behaviour (task-4, item 2).
 *
 * Every structural assertion goes through `shared/edit.ts` so the spec pins the
 * *contract* — materialize first, then the edit — rather than a hand-rolled
 * expectation that could drift from the model.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { createHarness } from './helpers/settings-harness.tsx'
import { Section } from '../src/client/settings/Section.tsx'
import { emptyProfileConfig, SHELL_MORE_ID, SHELL_MORE_ORDER, type ProfileConfig } from '../src/shared/config.ts'
import type { RegisteredPanel } from '../src/shared/model.ts'
import { materializeSequence, moveRow, setGroupHidden, setPanelHidden, type LiveRow } from '../src/shared/edit.ts'

function profileWith(ids: readonly string[]): ProfileConfig {
  return { sequence: ids.map(id => ({ type: 'entry' as const, id })), entries: {} }
}

// vitest runs without globals, so testing-library cannot auto-register cleanup.
afterEach(cleanup)

function panelRows(ids: readonly string[]): LiveRow[] {
  return ids.map(id => ({ kind: 'panel', id }))
}

function renderPage(profile: ProfileConfig): ReturnType<typeof createHarness> {
  const harness = createHarness({ profile })
  render(<Section deps={harness.deps} />)
  return harness
}

function rowOf(id: string): HTMLElement {
  const row = document.querySelector(`[data-row-id="${id}"]`)
  if (row === null) throw new Error(`no row rendered for "${id}"`)
  return row as HTMLElement
}

describe('SequenceEditor', () => {
  it('renders a row per plan row, with its glyph, name and badges', () => {
    const harness = renderPage({
      sequence: [
        { type: 'entry', id: 'plugins' },
        { type: 'group', id: 'group:g1', members: ['schedules', 'skills', 'ghost'] },
      ],
      entries: { plugins: { hidden: true } },
    })

    expect(harness.plan().rows.map(row => row.id)).toEqual(['plugins', 'group:g1'])

    const plugins = rowOf('plugins')
    expect(within(plugins).getByText('Plugins')).toBeTruthy()
    expect(plugins.querySelector('[data-badge="hidden"]')?.textContent).toBe('Hidden')
    expect(plugins.querySelector('[data-glyph]')).not.toBeNull()

    const group = rowOf('group:g1')
    expect(group.querySelector('[data-badge="group"]')?.textContent).toBe('3 panels')
    // The group's own label defaults to its first live member's name.
    expect((group.querySelector('[data-action="select"]') as HTMLElement).textContent).toContain('Scheduled tasks')
    const ghost = group.querySelector('[data-member-id="ghost"]')
    expect(ghost).not.toBeNull()
    expect((ghost as HTMLElement).querySelector('[data-badge="missing"]')).not.toBeNull()
  })

  it('moves a row down through materializeSequence', () => {
    const profile = profileWith(['plugins', 'schedules', 'skills'])
    const harness = renderPage(profile)

    fireEvent.click(within(rowOf('plugins')).getByRole('button', { name: 'Move down' }))

    expect(harness.updates).toHaveLength(1)
    expect(harness.updates[0]).toEqual(moveRow(materializeSequence(profile, panelRows(['plugins', 'schedules', 'skills'])), 'plugins', 1))
    expect(harness.updates[0]?.sequence.map(item => item.id)).toEqual(['schedules', 'plugins', 'skills'])
  })

  it('keeps the move-up button disabled on the first row', () => {
    renderPage(profileWith(['plugins', 'schedules']))
    const up = within(rowOf('plugins')).getByRole('button', { name: 'Move up' })
    expect((up as HTMLButtonElement).disabled).toBe(true)
  })

  it('groups a row with the next row', () => {
    const harness = renderPage(profileWith(['plugins', 'schedules', 'skills']))

    fireEvent.click(within(rowOf('plugins')).getByRole('button', { name: 'Group with next' }))

    const next = harness.updates[0]
    expect(next?.sequence).toHaveLength(2)
    const group = next?.sequence[0]
    expect(group?.type).toBe('group')
    if (group?.type !== 'group') throw new Error('expected the first item to be a group')
    expect(group.members).toEqual(['plugins', 'schedules'])
    // No explicit name is written: README §2.6 makes the trigger's default
    // identity the first member's own name, resolved when it renders (so it also
    // follows a language switch instead of freezing the creation-time one).
    expect(group.label).toBeUndefined()
    expect(next?.sequence[1]).toEqual({ type: 'entry', id: 'skills' })
  })

  it('dissolves a group back into bare rows', () => {
    const profile: ProfileConfig = {
      sequence: [{ type: 'group', id: 'group:g1', members: ['plugins', 'schedules'] }, { type: 'entry', id: 'skills' }],
      entries: {},
    }
    const harness = renderPage(profile)

    fireEvent.click(within(rowOf('group:g1')).getByRole('button', { name: 'Ungroup' }))

    expect(harness.updates[0]?.sequence).toEqual([
      { type: 'entry', id: 'plugins' },
      { type: 'entry', id: 'schedules' },
      { type: 'entry', id: 'skills' },
    ])
  })

  it('adds a dragged row to the group row it is dropped on', () => {
    const profile: ProfileConfig = {
      sequence: [
        { type: 'entry', id: 'plugins' },
        { type: 'group', id: 'group:g1', members: ['schedules', 'skills'] },
      ],
      entries: {},
    }
    const harness = renderPage(profile)
    const source = rowOf('plugins')
    const target = rowOf('group:g1')

    fireEvent.dragStart(source)
    fireEvent.dragOver(target)
    fireEvent.drop(target)

    const next = harness.updates[0]
    expect(next?.sequence).toHaveLength(1)
    const group = next?.sequence[0]
    if (group?.type !== 'group') throw new Error('expected one group to remain')
    expect(group.members).toEqual(['schedules', 'skills', 'plugins'])
  })

  it('takes a member out of its group when it is dropped on the top level', () => {
    const profile: ProfileConfig = {
      sequence: [{ type: 'group', id: 'group:g1', members: ['plugins', 'schedules'] }, { type: 'entry', id: 'skills' }],
      entries: {},
    }
    const harness = renderPage(profile)
    const member = document.querySelector('[data-member-id="plugins"]')
    if (member === null) throw new Error('no member rendered')

    fireEvent.dragStart(member)
    fireEvent.drop(screen.getByTestId('dsh-panellist-settings-dropZone'))

    const next = harness.updates[0]
    expect(next?.sequence.map(item => item.type)).toEqual(['group', 'entry', 'entry'])
    const group = next?.sequence[0]
    if (group?.type !== 'group') throw new Error('expected the group to survive')
    expect(group.members).toEqual(['schedules'])
    expect(next?.sequence[1]).toEqual({ type: 'entry', id: 'plugins' })
  })

  it('opens a member’s own editor from the member list of its group', () => {
    // A member is a panel like any other: its name in the list is the way into
    // its own name / icon editor. Without that affordance the entries folded
    // into a group could not be edited at all — they have no top-level row.
    const harness = renderPage({
      sequence: [{ type: 'group', id: 'group:g1', members: ['plugins', 'schedules'] }],
      entries: {},
    })

    const select = rowOf('group:g1').querySelector('[data-member-id="schedules"] [data-action="select"]')
    if (select === null) throw new Error('the member row has no select affordance')
    fireEvent.click(select)

    expect(document.querySelector('[data-editor="panel"][data-editor-id="schedules"]')).not.toBeNull()
    expect(rowOf('group:g1').querySelector('[data-member-id="schedules"]')?.getAttribute('data-selected')).toBe('true')
    // Selecting is navigation, not a configuration write.
    expect(harness.updates).toEqual([])
  })

  it('hides and shows a group member from its own row', () => {
    // A member's rail row is already suppressed, so "hidden" inside a group
    // means "leave it out of the group's menu" — but the entry point is the
    // same per-row Hide/Show button every other row has.
    const initial: ProfileConfig = {
      sequence: [{ type: 'group', id: 'group:g1', members: ['plugins', 'schedules'] }],
      entries: {},
    }
    const harness = renderPage(initial)

    const member = rowOf('group:g1').querySelector('[data-member-id="schedules"]')
    if (member === null) throw new Error('no member row rendered')
    const toggle = member.querySelector('[data-action="memberToggleHidden"]')
    if (toggle === null) throw new Error('the member row has no hide/show affordance')

    // Hide/Show is the LAST control on the row, like every other row's: the
    // order is "move, then act, then visibility" (↑ ↓ − 隐藏).
    const order = Array.from(member.querySelectorAll('[data-action]')).map(node => node.getAttribute('data-action'))
    expect(order).toEqual(['select', 'memberMoveUp', 'memberMoveDown', 'memberRemove', 'memberToggleHidden'])

    fireEvent.click(toggle)
    expect(harness.updates[0]).toEqual({
      sequence: initial.sequence,
      entries: { schedules: { hidden: true } },
    })

    // The store accepts it: the same button now offers the way back, and the
    // row carries the same "hidden" badge a top-level row does.
    const hidden = setPanelHidden(initial, 'schedules', true)
    harness.setProfile(hidden)
    const memberAfter = rowOf('group:g1').querySelector('[data-member-id="schedules"]')
    expect(memberAfter?.querySelector('[data-badge="hidden"]')).not.toBeNull()
    fireEvent.click(memberAfter?.querySelector('[data-action="memberToggleHidden"]') as HTMLElement)
    expect(harness.updates[1]).toEqual(setPanelHidden(hidden, 'schedules', false))
  })

  it('lists the whole rail from the start, with no gate to open first', () => {
    const harness = renderPage(emptyProfileConfig())

    // Nothing is configured yet, so the plan is in "the contributors' order
    // stands" mode and writes no `order` at all…
    expect(harness.plan().reordering).toBe(false)
    // …and the list is nevertheless complete from the first open: there is no
    // banner to read and no "use the current order as a starting point" step in
    // front of the rows the user came to edit.
    expect(document.querySelectorAll('[data-row-kind]')).toHaveLength(3)
    expect(document.querySelector('[data-row-id="schedules"]')).not.toBeNull()
    expect(document.querySelector('[data-action="materialize"]')).toBeNull()
    expect(screen.queryByText(/no order is written/)).toBeNull()

    // The first structural edit turns the live order into an explicit sequence
    // on its way in, so the gate stays invisible in both directions.
    fireEvent.click(within(rowOf('plugins')).getByRole('button', { name: 'Move down' }))
    expect(harness.updates[0]?.sequence.map(item => item.id)).toEqual(['schedules', 'plugins', 'skills'])
  })

  it('hides and shows a row straight from the list', () => {
    const initial = profileWith(['plugins', 'schedules'])
    const harness = renderPage(initial)

    // The button is a command whose name is the action ("Hide" / "Show"), so the
    // label flips with the state instead of an aria-pressed toggle.
    fireEvent.click(within(rowOf('plugins')).getByRole('button', { name: 'Hide' }))
    expect(harness.updates[0]).toEqual(setPanelHidden(initial, 'plugins', true))

    // The store accepts it: the same button now offers the way back.
    const hidden = setPanelHidden(initial, 'plugins', true)
    harness.setProfile(hidden)
    fireEvent.click(within(rowOf('plugins')).getByRole('button', { name: 'Show' }))
    expect(harness.updates[1]).toEqual(setPanelHidden(hidden, 'plugins', false))
  })

  it('hides a row WITHOUT materializing the sequence', () => {
    // The redesign's central property: hiding is one row's override, not a
    // structural edit. Started from an empty profile on purpose — with an
    // already-materialized sequence, `apply` and `applyStructural` would produce
    // the same update and the property would go untested.
    const harness = renderPage(emptyProfileConfig())
    fireEvent.click(within(rowOf('plugins')).getByRole('button', { name: 'Hide' }))
    expect(harness.updates[0]).toEqual({
      sequence: [],
      entries: { plugins: { hidden: true } },
    })
    // The rail order is still the contributors' own: nothing was taken over.
    expect(harness.plan().reordering).toBe(false)
  })

  it('hides a group trigger through the same button', () => {
    const initial: ProfileConfig = {
      sequence: [{ type: 'group', id: 'group:g1', members: ['plugins', 'schedules'] }],
      entries: {},
    }
    const harness = renderPage(initial)
    // The group row's own toggle (`toggleHidden`), not the member rows' —
    // those carry their own `memberToggleHidden` buttons.
    const toggle = rowOf('group:g1').querySelector('[data-action="toggleHidden"]')
    if (toggle === null) throw new Error('the group row has no hide/show affordance')
    fireEvent.click(toggle)
    expect(harness.updates[0]).toEqual(setGroupHidden(initial, 'group:g1', true))
  })

  it('says so when nothing is registered at all', () => {
    const harness = createHarness({ profile: emptyProfileConfig(), registered: [] })
    render(<Section deps={harness.deps} />)
    expect(screen.getByText('No panel is registered on this profile yet.')).toBeTruthy()
  })
})

describe('SequenceEditor: the shell’s More row', () => {
  /** The contributors' list, plus the synthetic registration the controller adds. */
  const REGISTERED: RegisteredPanel[] = [
    { id: 'plugins', label: 'Plugins', order: 10 },
    { id: 'schedules', label: 'Scheduled tasks', order: 20 },
    { id: 'skills', label: 'Skills', order: 30 },
    { id: SHELL_MORE_ID, label: 'More', order: SHELL_MORE_ORDER },
  ]

  function renderShellPage(profile: ProfileConfig, painted = true): ReturnType<typeof createHarness> {
    const harness = createHarness({
      profile,
      registered: REGISTERED,
      // A build that paints no More row: probe 5 answers `no-row`, and the page
      // has to flag the row rather than pretend an edit will move something.
      selfCheck: painted
        ? undefined
        : {
            results: [
              { id: 'registry', ok: true },
              { id: 'rail', ok: true },
              { id: 'active', ok: true },
              { id: 'settingsNav', ok: true },
              { id: 'shellMore', ok: true, state: 'no-row' },
            ],
          },
    })
    render(<Section deps={harness.deps} />)
    return harness
  }

  function button(id: string, action: string): HTMLButtonElement {
    const element = rowOf(id).querySelector(`[data-action="${action}"]`)
    if (element === null) throw new Error(`row "${id}" has no ${action} action`)
    return element as HTMLButtonElement
  }

  it('lists the row last, flagged as a shell row', () => {
    renderShellPage(emptyProfileConfig())
    expect(document.querySelectorAll('[data-row-id]')).toHaveLength(4)
    const row = rowOf(SHELL_MORE_ID)
    expect(row.getAttribute('data-row-shell')).toBe('true')
    expect(row.querySelector('[data-badge="shell"]')?.textContent).toBe('Shell row')
    expect(row.querySelector('[data-glyph]')).not.toBeNull()
    expect(within(row).getByText('More')).toBeTruthy()
    // The other rows are ordinary panels.
    expect(rowOf('plugins').getAttribute('data-row-shell')).toBeNull()
  })

  it('cannot be grouped, in either direction', () => {
    renderShellPage(profileWith(['plugins', SHELL_MORE_ID, 'skills']))
    expect(button(SHELL_MORE_ID, 'groupWithNext').disabled).toBe(true)
    // The row above must not fold it in either.
    expect(button('plugins', 'groupWithNext').disabled).toBe(true)
    // Rows that do not touch it keep the action.
    expect(button('skills', 'groupWithNext').disabled).toBe(false)
  })

  it('hides through the ordinary panel override', () => {
    const initial = emptyProfileConfig()
    const harness = renderShellPage(initial)
    fireEvent.click(within(rowOf(SHELL_MORE_ID)).getByRole('button', { name: 'Hide' }))
    expect(harness.updates[0]).toEqual(setPanelHidden(initial, SHELL_MORE_ID, true))
  })

  it('moves like any other row', () => {
    const initial = profileWith(['plugins', SHELL_MORE_ID])
    const harness = renderShellPage(initial)
    fireEvent.click(within(rowOf(SHELL_MORE_ID)).getByRole('button', { name: 'Move up' }))
    const rows = panelRows(['plugins', SHELL_MORE_ID, 'schedules', 'skills'])
    expect(harness.updates[0]).toEqual(moveRow(materializeSequence(initial, rows), SHELL_MORE_ID, -1))
  })

  it('flags the row when this build paints no More row at all', () => {
    renderShellPage(emptyProfileConfig(), false)
    const row = rowOf(SHELL_MORE_ID)
    expect(row.querySelector('[data-badge="shell-unavailable"]')?.textContent).toBe('Not painted here')
    // Still editable: the profile keeps its position and Hide switch for the
    // build that paints the row again.
    expect(row.querySelector('[data-badge="shell"]')?.textContent).toBe('Shell row')
    expect(button(SHELL_MORE_ID, 'toggleHidden').disabled).toBe(false)
  })

  it('says nothing about availability while the row is paintable', () => {
    renderShellPage(emptyProfileConfig())
    expect(rowOf(SHELL_MORE_ID).querySelector('[data-badge="shell-unavailable"]')).toBeNull()
  })
})
