import { Trans, useLingui } from '@lingui/react/macro'
import {
  ClipboardListIcon,
  DocumentAddIcon,
  MenuIcon,
} from '@heroicons/react/solid'
import { type MediaItemType, MediaType } from '@maintainerr/contracts'
import { isEqual, noop } from 'lodash-es'
import {
  type KeyboardEvent,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react'
import { arrayMove, List } from 'react-movable'
import { useRuleUsernames } from '../../../../api/rules'
import AddButton from '../../../Common/AddButton'
import Alert from '../../../Common/Alert'
import SectionHeading from '../../../Common/SectionHeading'
import RuleInput, { RULE_USERNAMES_DATALIST_ID } from './RuleInput'
import { withSectionOperator } from './withSectionOperator'

export interface IRule {
  operator: string | null
  firstVal: [string, string]
  lastVal?: [string, string]
  section?: number
  customVal?: { ruleTypeId: number; value: string | number }
  arrDiskPath?: string
  username?: string
  action: number
}

export interface ILoadedRule {
  uniqueID: number
  rules: IRule[]
}

interface iRuleCreator {
  mediaType?: MediaType
  dataType?: MediaItemType
  editData?: { rules: IRule[] }
  onUpdate: (rules: IRule[]) => void
  onCancel: () => void
  radarrSettingsId?: number | null
  sonarrSettingsId?: number | null
  sportarrSettingsId?: number | null
}

// `operator` is what an incomplete rule's card shows.
type RuleSlot = { uid: string; rule: IRule | null; operator?: string }
type SectionSlot = { uid: string; rules: RuleSlot[] }

let uidCounter = 0
const newUid = (prefix: string) => `${prefix}-${++uidCounter}`

const DRAG_KEYS = new Set([' ', 'ArrowUp', 'ArrowDown', 'j', 'k', 'Escape'])
const stopDragKeyPropagation =
  (inner: ((e: KeyboardEvent) => void) | undefined) => (e: KeyboardEvent) => {
    inner?.(e)
    if (DRAG_KEYS.has(e.key)) e.stopPropagation()
  }

const buildInitialSections = (
  editData: { rules: IRule[] } | undefined,
): SectionSlot[] => {
  if (!editData?.rules?.length) {
    return [{ uid: newUid('s'), rules: [{ uid: newUid('r'), rule: null }] }]
  }

  const grouped = new Map<number, IRule[]>()
  for (const rule of editData.rules) {
    const key = rule.section ?? 0
    const list = grouped.get(key) ?? []
    list.push(rule)
    grouped.set(key, list)
  }

  return Array.from(grouped.keys())
    .sort((a, b) => a - b)
    .map((key) => ({
      uid: newUid('s'),
      rules: grouped.get(key)!.map((rule) => ({ uid: newUid('r'), rule })),
    }))
}

const flattenSections = (sections: SectionSlot[]): IRule[] =>
  sections.flatMap(({ rules: slots }, section) =>
    withSectionOperator(
      slots.flatMap(({ rule }) => (rule ? { ...rule, section } : [])),
      section === 0 ? null : (slots[0].rule ?? slots[0]).operator,
    ),
  )

const RuleCreator = (props: iRuleCreator) => {
  const { t } = useLingui()
  const [sections, setSections] = useState<SectionSlot[]>(() =>
    buildInitialSections(props.editData),
  )
  const didMountRef = useRef(false)
  // Reads the cache only: a rule card that needs users is what fetches them.
  const { data: ruleUsernames = [] } = useRuleUsernames({ enabled: false })

  const emitUpdate = useEffectEvent(() => {
    props.onUpdate(flattenSections(sections))
  })

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true
      return
    }
    emitUpdate()
  }, [sections])

  const handleCommit = (uid: string) => (rule: IRule) => {
    setSections((prev) => {
      let changed = false
      const next = prev.map((section) => ({
        ...section,
        rules: section.rules.map((slot) => {
          if (slot.uid !== uid) return slot
          if (slot.rule && isEqual(slot.rule, rule)) return slot
          changed = true
          return { ...slot, rule }
        }),
      }))
      return changed ? next : prev
    })
  }

  const handleIncomplete = (uid: string) => (operator?: string) => {
    setSections((prev) => {
      let changed = false
      const next = prev.map((section) => ({
        ...section,
        rules: section.rules.map((slot) => {
          if (
            slot.uid !== uid ||
            (slot.rule === null && slot.operator === operator)
          ) {
            return slot
          }
          changed = true
          return { ...slot, rule: null, operator }
        }),
      }))
      return changed ? next : prev
    })
  }

  const handleDelete = (sectionUid: string, ruleUid: string) => () => {
    setSections((prev) => {
      const next = prev
        .map((section) =>
          section.uid !== sectionUid
            ? section
            : {
                ...section,
                rules: section.rules.filter((slot) => slot.uid !== ruleUid),
              },
        )
        .filter((section) => section.rules.length > 0)
      return next.length > 0
        ? next
        : [{ uid: newUid('s'), rules: [{ uid: newUid('r'), rule: null }] }]
    })
  }

  const addRule = (sectionUid: string) => {
    const uid = newUid('r')
    setSections((prev) =>
      prev.map((section) =>
        section.uid !== sectionUid
          ? section
          : { ...section, rules: [...section.rules, { uid, rule: null }] },
      ),
    )
  }

  const addSection = () => {
    const ruleUid = newUid('r')
    setSections((prev) => [
      ...prev,
      { uid: newUid('s'), rules: [{ uid: ruleUid, rule: null }] },
    ])
  }

  const reorderRules = (
    sectionUid: string,
    oldIndex: number,
    newIndex: number,
  ) => {
    if (oldIndex === newIndex) return
    setSections((prev) =>
      prev.map((section) =>
        section.uid !== sectionUid
          ? section
          : { ...section, rules: arrayMove(section.rules, oldIndex, newIndex) },
      ),
    )
  }

  const reorderSections = (oldIndex: number, newIndex: number) => {
    if (oldIndex === newIndex) return
    setSections((prev) => arrayMove(prev, oldIndex, newIndex))
  }

  const totalRules = sections.reduce((n, s) => n + s.rules.length, 0)
  const completed = sections.reduce(
    (n, s) => n + s.rules.filter((r) => r.rule !== null).length,
    0,
  )
  const allowDelete = totalRules > 1
  const hasIncompleteRule = sections.some((section) =>
    section.rules.some((slot) => slot.rule === null),
  )

  return (
    <div className="text-zinc-100">
      <datalist id={RULE_USERNAMES_DATALIST_ID}>
        {ruleUsernames.map((username) => (
          <option key={username} value={username} />
        ))}
      </datalist>
      <List
        lockVertically
        values={sections}
        onChange={({ oldIndex, newIndex }) =>
          reorderSections(oldIndex, newIndex)
        }
        renderList={({ children, props: listProps }) => (
          <div ref={listProps.ref} className="flex flex-col space-y-4">
            {children}
          </div>
        )}
        renderItem={({
          value: section,
          props: itemProps,
          index,
          isDragged: isSectionCopy,
        }) => {
          const sectionNumber = (index ?? 0) + 1
          const rulesBefore = sections
            .slice(0, sectionNumber - 1)
            .reduce((n, s) => n + s.rules.length, 0)
          const { key: itemKey, style: itemStyle, ...itemRest } = itemProps
          return (
            <div
              key={section.uid}
              {...itemRest}
              style={{ ...itemStyle, listStyle: 'none' }}
            >
              <div className="rounded-lg bg-zinc-700 px-6 py-0.5 shadow-md">
                <div className="flex items-center">
                  <button
                    type="button"
                    data-movable-handle
                    tabIndex={-1}
                    className="mr-2 flex h-10 w-10 cursor-grab items-center justify-center rounded-sm text-zinc-400 hover:bg-zinc-600 hover:text-zinc-100 active:cursor-grabbing md:h-6 md:w-6"
                    title={t`Drag to reorder section`}
                    aria-label={t`Drag handle for section ${{ sectionNumber }}`}
                  >
                    <MenuIcon className="h-4 w-4" />
                  </button>
                  <div className="flex-1">
                    <SectionHeading label={t`Section #${{ sectionNumber }}`} />
                  </div>
                </div>

                <List
                  lockVertically
                  values={section.rules}
                  onChange={({ oldIndex, newIndex }) =>
                    reorderRules(section.uid, oldIndex, newIndex)
                  }
                  renderList={({ children, props: rulesListProps }) => (
                    <div
                      ref={rulesListProps.ref}
                      className="flex flex-col space-y-2"
                    >
                      {children}
                    </div>
                  )}
                  renderItem={({
                    value: slot,
                    props: ruleProps,
                    index: ruleIndex,
                    isDragged: isRuleCopy,
                  }) => {
                    const tagId = (ruleIndex ?? 0) + 1
                    const absoluteId = rulesBefore + tagId
                    // The copy drawn while dragging is a live card as well; only
                    // the rule's own card reports.
                    const isCopy = isSectionCopy || isRuleCopy
                    const {
                      key: ruleKey,
                      style: ruleStyle,
                      onKeyDown: ruleOnKeyDown,
                      ...ruleRest
                    } = ruleProps
                    return (
                      <div
                        key={slot.uid}
                        {...ruleRest}
                        onKeyDown={stopDragKeyPropagation(ruleOnKeyDown)}
                        style={{ ...ruleStyle, listStyle: 'none' }}
                      >
                        <div className="flex w-full items-start">
                          <button
                            type="button"
                            data-movable-handle
                            tabIndex={-1}
                            className="mt-3 mr-2 flex h-10 w-10 shrink-0 cursor-grab items-center justify-center rounded-sm text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100 active:cursor-grabbing md:mt-5 md:h-6 md:w-6"
                            title={t`Drag to reorder rule`}
                            aria-label={t`Drag handle for rule ${{ tagId }} in section ${{ sectionNumber }}`}
                          >
                            <MenuIcon className="h-4 w-4" />
                          </button>
                          <div className="min-w-0 flex-1">
                            <RuleInput
                              id={absoluteId}
                              tagId={tagId}
                              section={sectionNumber}
                              editData={
                                slot.rule ? { rule: slot.rule } : undefined
                              }
                              mediaType={props.mediaType}
                              dataType={props.dataType}
                              radarrSettingsId={props.radarrSettingsId}
                              sonarrSettingsId={props.sonarrSettingsId}
                              sportarrSettingsId={props.sportarrSettingsId}
                              onCommit={isCopy ? noop : handleCommit(slot.uid)}
                              onIncomplete={
                                isCopy ? noop : handleIncomplete(slot.uid)
                              }
                              onDelete={handleDelete(section.uid, slot.uid)}
                              allowDelete={allowDelete}
                            />
                          </div>
                        </div>
                      </div>
                    )
                  }}
                />

                {!hasIncompleteRule ? (
                  <div className="flex w-full justify-start py-2">
                    <AddButton
                      className="mx-0"
                      onClick={() => addRule(section.uid)}
                      title={t`Add a new rule to Section ${{ sectionNumber }}`}
                      text={t`Add Rule`}
                      icon={<DocumentAddIcon className="h-5 w-5" />}
                      buttonSize="sm"
                    />
                  </div>
                ) : null}
              </div>
            </div>
          )
        }}
      />

      {!hasIncompleteRule ? (
        <div className="flex w-full justify-start py-2 pl-6">
          <div>
            <AddButton
              className="mx-0"
              onClick={addSection}
              title={t`Add a new section`}
              text={t`New Section`}
              icon={<ClipboardListIcon className="h-5 w-5" />}
              buttonSize="sm"
            />
          </div>
        </div>
      ) : null}

      {completed !== totalRules ? (
        <div className="mt-5">
          <Alert type="error">
            <Trans>Some incomplete rules won&apos;t be saved</Trans>{' '}
          </Alert>
        </div>
      ) : null}
    </div>
  )
}

export default RuleCreator
