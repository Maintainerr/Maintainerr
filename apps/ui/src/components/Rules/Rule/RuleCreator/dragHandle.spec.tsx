import { Application, MediaType, RulePossibility } from '@maintainerr/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildQuerySuccessResult } from '../../../../test-utils/queryResults'
import { act, fireEvent, render, screen } from '../../../../test-utils/render'
import RuleCreator from './index'

const ruleConstants = {
  applications: [
    {
      id: Application.PLEX,
      name: 'Plex',
      mediaType: MediaType.BOTH,
      props: [
        {
          id: 1,
          name: 'viewCount',
          humanName: 'Times viewed',
          mediaType: MediaType.BOTH,
          type: { key: '0', possibilities: [RulePossibility.EXISTS] },
        },
      ],
    },
  ],
}

vi.mock('../../../../api/rules', () => ({
  useRuleConstants: () => buildQuerySuccessResult(ruleConstants),
  useRadarrDiskspace: () => buildQuerySuccessResult([]),
  useSonarrDiskspace: () => buildQuerySuccessResult([]),
  useRuleUsernames: () => buildQuerySuccessResult([]),
}))

vi.mock('../../../../hooks/useMediaServerType', () => ({
  useMediaServerType: () => ({ isPlex: true, isJellyfin: false }),
}))

const renderTwoSections = () =>
  render(
    <RuleCreator
      onUpdate={vi.fn()}
      onCancel={vi.fn()}
      editData={{
        rules: [null, '0'].map(
          (operator, section) =>
            ({
              operator,
              firstVal: [Application.PLEX, 1],
              action: RulePossibility.EXISTS,
              section,
            }) as never,
        ),
      }}
    />,
  )

const press = (item: string) => {
  fireEvent.mouseDown(screen.getByLabelText(`Drag handle for ${item}`))
  // react-movable draws the pressed item a second time.
  expect(screen.getAllByLabelText(`Drag handle for ${item}`)).toHaveLength(2)
  fireEvent.mouseUp(document)
  act(() => {
    vi.runAllTimers()
  })
  expect(screen.getAllByLabelText(`Drag handle for ${item}`)).toHaveLength(1)
}

const expectBothRulesComplete = () => {
  expect(screen.getAllByText('Section Operator')).toHaveLength(1)
  expect(screen.queryByText("Some incomplete rules won't be saved")).toBeNull()
}

describe('RuleCreator drag handles', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it.each(['section 1', 'rule 1 in section 1'])(
    'leaves the first rule as it is when the handle of %s is pressed',
    (item) => {
      renderTwoSections()

      press(item)

      expectBothRulesComplete()
    },
  )

  it.each(['section 2', 'rule 1 in section 2'])(
    'keeps the first rule when it is moved down, the handle of %s pressed, and moved back up',
    (item) => {
      renderTwoSections()
      const move = (from: number, key: string) => {
        const section = screen
          .getByLabelText(`Drag handle for section ${from}`)
          .closest('[aria-roledescription]')!
        for (const pressed of [' ', key, ' ']) {
          fireEvent.keyDown(section, { key: pressed })
        }
      }

      move(1, 'ArrowDown')
      press(item)
      move(2, 'ArrowUp')

      expectBothRulesComplete()
    },
  )
})
