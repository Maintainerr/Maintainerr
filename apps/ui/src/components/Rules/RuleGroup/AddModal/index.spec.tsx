import {
  Application,
  type MediaLibrary,
  ServarrAction,
} from '@maintainerr/contracts'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { useMediaServerLibraries } from '../../../../api/media-server'
import {
  useCreateRuleGroup,
  type UseCreateRuleGroupResult,
  useRuleConstants,
} from '../../../../api/rules'
import {
  type IServarrSetting,
  useServarrSettings,
} from '../../../../api/settings'
import type { IConstants } from '../../../../contexts/constants-context'
import { buildQuerySuccessResult } from '../../../../test-utils/queryResults'
import { fireEvent, render, screen } from '../../../../test-utils/render'
import { buildRuleGroup } from '../../../../test-utils/ruleGroups'
import type { ICollection } from '../../../Collection'
import RuleCreator from '../../Rule/RuleCreator'
import AddModal, {
  getStoredLibraryFallbackState,
  ruleGroupFormSchema,
} from './index'

vi.mock('../../../../api/media-server', () => ({
  useMediaServerLibraries: vi.fn(),
}))

vi.mock('../../../../api/settings', () => ({
  useServarrSettings: vi.fn(),
}))

vi.mock('../../../../api/rules', () => ({
  useCreateRuleGroup: vi.fn(() => ({ mutateAsync: vi.fn() })),
  useUpdateRuleGroup: () => ({ mutateAsync: vi.fn() }),
  useRuleConstants: vi.fn(),
}))

vi.mock('../../../../api/overlays', () => ({
  getOverlayTemplates: () => Promise.resolve([]),
}))

vi.mock('../../../../hooks/useMediaServerType', () => ({
  useMediaServerType: () => ({ isPlex: true, mediaServerType: 'plex' }),
}))

vi.mock('../../Rule/RuleCreator', () => ({ default: vi.fn(() => null) }))

describe('ruleGroupFormSchema', () => {
  it('allows missing arr server selection for fallback media server delete actions', () => {
    const result = ruleGroupFormSchema.safeParse({
      name: 'Rule group',
      description: '',
      libraryId: '1',
      dataType: 'movie',
      arrAction: ServarrAction.DELETE,
      deleteAfterDays: 30,
      keepLogsForMonths: 6,
      tautulliWatchedPercentOverride: undefined,
      showRecommended: true,
      showHome: true,
      overlayEnabled: false,
      overlayTemplateId: null,
      listExclusions: true,
      cleanupLeftoverFolders: false,
      forceSeerr: false,
      forceOmbi: false,
      manualCollection: false,
      manualCollectionName: '',
      sortTitle: '',
      active: true,
      useRules: true,
      radarrSettingsId: null,
      sonarrSettingsId: undefined,
      radarrQualityProfileId: undefined,
      sonarrQualityProfileId: undefined,
      ruleHandlerCronSchedule: null,
    })

    expect(result.success).toBe(true)
  })

  it('rejects null Radarr quality profile for CHANGE_QUALITY_PROFILE movie actions', () => {
    const result = ruleGroupFormSchema.safeParse({
      name: 'Rule group',
      description: '',
      libraryId: '1',
      dataType: 'movie',
      arrAction: ServarrAction.CHANGE_QUALITY_PROFILE,
      deleteAfterDays: undefined,
      keepLogsForMonths: 6,
      tautulliWatchedPercentOverride: undefined,
      showRecommended: true,
      showHome: true,
      overlayEnabled: false,
      overlayTemplateId: null,
      listExclusions: true,
      cleanupLeftoverFolders: false,
      forceSeerr: false,
      forceOmbi: false,
      manualCollection: false,
      manualCollectionName: '',
      sortTitle: '',
      active: true,
      useRules: true,
      radarrSettingsId: 1,
      sonarrSettingsId: undefined,
      radarrQualityProfileId: null,
      sonarrQualityProfileId: undefined,
      ruleHandlerCronSchedule: null,
    })

    expect(result.success).toBe(false)

    if (result.success) {
      return
    }

    expect(result.error.flatten().fieldErrors.radarrQualityProfileId).toEqual([
      'Quality profile is required for this action',
    ])
  })

  it('requires a Sportarr quality profile for CHANGE_QUALITY_PROFILE on a Sportarr-managed show collection', () => {
    const base = {
      name: 'Rule group',
      description: '',
      libraryId: '1',
      dataType: 'show',
      arrAction: ServarrAction.CHANGE_QUALITY_PROFILE,
      deleteAfterDays: undefined,
      keepLogsForMonths: 6,
      tautulliWatchedPercentOverride: undefined,
      showRecommended: true,
      showHome: true,
      overlayEnabled: false,
      overlayTemplateId: null,
      listExclusions: false,
      cleanupLeftoverFolders: false,
      forceSeerr: false,
      forceOmbi: false,
      manualCollection: false,
      manualCollectionName: '',
      sortTitle: '',
      active: true,
      useRules: true,
      radarrSettingsId: undefined,
      sonarrSettingsId: undefined,
      sportarrSettingsId: 1,
      radarrQualityProfileId: undefined,
      sonarrQualityProfileId: undefined,
      sportarrQualityProfileId: null,
      ruleHandlerCronSchedule: null,
    }

    const missing = ruleGroupFormSchema.safeParse(base)
    expect(missing.success).toBe(false)
    if (!missing.success) {
      // The error must land on the Sportarr profile field, not the Sonarr one
      // (which isn't rendered for a Sportarr-managed collection).
      expect(
        missing.error.flatten().fieldErrors.sportarrQualityProfileId,
      ).toEqual(['Quality profile is required for this action'])
      expect(
        missing.error.flatten().fieldErrors.sonarrQualityProfileId,
      ).toBeUndefined()
    }

    const provided = ruleGroupFormSchema.safeParse({
      ...base,
      sportarrQualityProfileId: 7,
    })
    expect(provided.success).toBe(true)
  })

  // Radarr runs it as Delete; an API client may have saved it, and renaming
  // such a rule must not ask for another action.
  it("accepts Radarr's unmonitor and delete existing on a movie rule", () => {
    const result = ruleGroupFormSchema.safeParse({
      name: 'Rule group',
      description: '',
      libraryId: '1',
      dataType: 'movie',
      arrAction: ServarrAction.UNMONITOR_DELETE_EXISTING,
      deleteAfterDays: 30,
      keepLogsForMonths: 6,
      showRecommended: true,
      showHome: true,
      overlayEnabled: false,
      overlayTemplateId: null,
      listExclusions: false,
      cleanupLeftoverFolders: false,
      forceSeerr: false,
      forceOmbi: false,
      manualCollection: false,
      manualCollectionName: '',
      sortTitle: '',
      active: true,
      useRules: true,
      radarrSettingsId: 1,
      ruleHandlerCronSchedule: null,
    })

    expect(result.success).toBe(true)
  })

  it('rejects an action the chosen *arr cannot take for the media type', () => {
    const result = ruleGroupFormSchema.safeParse({
      name: 'Rule group',
      description: '',
      libraryId: '2',
      dataType: 'episode',
      arrAction: ServarrAction.UNMONITOR_DELETE_EXISTING,
      deleteAfterDays: 30,
      keepLogsForMonths: 6,
      showRecommended: true,
      showHome: true,
      overlayEnabled: false,
      overlayTemplateId: null,
      listExclusions: false,
      cleanupLeftoverFolders: false,
      forceSeerr: false,
      forceOmbi: false,
      manualCollection: false,
      manualCollectionName: '',
      sortTitle: '',
      active: true,
      useRules: true,
      sonarrSettingsId: 1,
      ruleHandlerCronSchedule: null,
    })

    expect(
      result.success ? undefined : result.error.flatten().fieldErrors.arrAction,
    ).toEqual(['Choose a supported action'])
  })

  it('shows the stored-library fallback when loading finished without the stored id or the query errored', () => {
    expect(
      getStoredLibraryFallbackState('library-1', undefined, false, true),
    ).toEqual({
      storedLibraryResolved: false,
      storedLibraryMissing: true,
      showStoredLibraryFallback: true,
    })

    expect(
      getStoredLibraryFallbackState(
        'library-1',
        [{ id: 'library-2', title: 'Shows', type: 'show' }],
        false,
        false,
      ),
    ).toEqual({
      storedLibraryResolved: false,
      storedLibraryMissing: true,
      showStoredLibraryFallback: true,
    })
  })
})

describe('AddModal', () => {
  // The server checks a stored 2 against the Radarr server it is saved with;
  // Delete would also offer the other Radarr servers.
  it('keeps a Radarr rule saved with unmonitor and delete existing when another Radarr server is chosen', () => {
    vi.mocked(useMediaServerLibraries).mockReturnValue(
      buildQuerySuccessResult<MediaLibrary[]>([
        { id: 'movies', title: 'Movies', type: 'movie' },
      ]),
    )
    vi.mocked(useRuleConstants).mockReturnValue(
      buildQuerySuccessResult<IConstants>({ applications: [] }),
    )
    vi.mocked(useServarrSettings).mockImplementation((type) =>
      buildQuerySuccessResult<IServarrSetting[]>(
        type === 'radarr'
          ? [1, 2].map((id) => ({
              id,
              serverName: `radarr ${id}`,
              url: '',
              apiKey: '',
            }))
          : [],
      ),
    )

    render(
      <MemoryRouter>
        <AddModal
          onCancel={vi.fn()}
          onSuccess={vi.fn()}
          editData={buildRuleGroup({
            libraryId: 'movies',
            dataType: 'movie',
            collection: {
              libraryId: 'movies',
              title: 'Movies',
              isActive: true,
              type: 'movie',
              arrAction: ServarrAction.UNMONITOR_DELETE_EXISTING,
              radarrSettingsId: 1,
              media: [],
              manualCollection: false,
              manualCollectionName: '',
              addDate: new Date(0),
              handledMediaAmount: 0,
              lastDurationInSeconds: 0,
              keepLogsForMonths: 6,
            },
          })}
        />
      </MemoryRouter>,
    )
    fireEvent.change(screen.getByLabelText('Radarr server *'), {
      target: { value: '2' },
    })

    expect(
      screen.getByLabelText<HTMLSelectElement>('Radarr action').value,
    ).toBe(String(ServarrAction.DELETE))
    expect(screen.queryByLabelText('radarr 1')).toBeNull()
  })

  // Radarr server 2 and Sonarr server 2 are different servers.
  it('drops the additional servers ticked for the previous library', () => {
    vi.mocked(useMediaServerLibraries).mockReturnValue(
      buildQuerySuccessResult<MediaLibrary[]>([
        { id: 'movies', title: 'Movies', type: 'movie' },
        { id: 'shows', title: 'Shows', type: 'show' },
      ]),
    )
    vi.mocked(useRuleConstants).mockReturnValue(
      buildQuerySuccessResult<IConstants>({ applications: [] }),
    )
    vi.mocked(useServarrSettings).mockImplementation((type) =>
      buildQuerySuccessResult<IServarrSetting[]>(
        type === 'sportarr'
          ? []
          : [1, 2].map((id) => ({
              id,
              serverName: `${type} ${id}`,
              url: '',
              apiKey: '',
            })),
      ),
    )

    render(
      <MemoryRouter>
        <AddModal onCancel={vi.fn()} onSuccess={vi.fn()} />
      </MemoryRouter>,
    )

    const library = screen.getByLabelText('Library *')
    fireEvent.change(library, { target: { value: 'movies' } })
    fireEvent.change(screen.getByLabelText('Radarr server *'), {
      target: { value: '1' },
    })
    fireEvent.click(screen.getByLabelText('radarr 2'))
    fireEvent.change(library, { target: { value: 'shows' } })
    fireEvent.change(screen.getByLabelText('Sonarr server *'), {
      target: { value: '1' },
    })

    expect(screen.getByLabelText<HTMLInputElement>('sonarr 2').checked).toBe(
      false,
    )
  })

  it('offers no poster for a clone, which would change the original', () => {
    vi.mocked(useMediaServerLibraries).mockReturnValue(
      buildQuerySuccessResult<MediaLibrary[]>([]),
    )
    vi.mocked(useRuleConstants).mockReturnValue(
      buildQuerySuccessResult<IConstants>({ applications: [] }),
    )
    vi.mocked(useServarrSettings).mockReturnValue(
      buildQuerySuccessResult<IServarrSetting[]>([]),
    )

    render(
      <MemoryRouter>
        <AddModal
          isCloneMode
          onCancel={vi.fn()}
          onSuccess={vi.fn()}
          editData={buildRuleGroup({ collection: { id: 42 } as ICollection })}
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('Save first to enable poster upload.')).toBeTruthy()
  })

  it('cannot be saved again while the list loads after a creation', () => {
    vi.mocked(useMediaServerLibraries).mockReturnValue(
      buildQuerySuccessResult<MediaLibrary[]>([]),
    )
    vi.mocked(useRuleConstants).mockReturnValue(
      buildQuerySuccessResult<IConstants>({ applications: [] }),
    )
    vi.mocked(useServarrSettings).mockReturnValue(
      buildQuerySuccessResult<IServarrSetting[]>([]),
    )
    vi.mocked(useCreateRuleGroup).mockReturnValue({
      mutateAsync: vi.fn() as UseCreateRuleGroupResult['mutateAsync'],
      isSuccess: true,
    } as UseCreateRuleGroupResult)
    onTestFinished(() => void vi.mocked(useCreateRuleGroup).mockReset())

    render(
      <MemoryRouter>
        <AddModal onCancel={vi.fn()} onSuccess={vi.fn()} />
      </MemoryRouter>,
    )

    for (const save of screen.getAllByRole('button', { name: 'Save' })) {
      expect((save as HTMLButtonElement).disabled).toBe(true)
    }
  })

  // OR, the next rule's own operator, would collect what this AND holds back.
  it.each([
    { section: 'a section', operator: '0', next: '1' },
    { section: 'a first section moved down', operator: null, next: '0' },
  ])(
    'keeps how $section joins the group when its first rule goes with a deselected *arr',
    ({ operator, next }) => {
      vi.mocked(useMediaServerLibraries).mockReturnValue(
        buildQuerySuccessResult<MediaLibrary[]>([
          { id: 'movies', title: 'Movies', type: 'movie' },
        ]),
      )
      vi.mocked(useRuleConstants).mockReturnValue(
        buildQuerySuccessResult<IConstants>({ applications: [] }),
      )
      vi.mocked(useServarrSettings).mockReturnValue(
        buildQuerySuccessResult<IServarrSetting[]>([
          { id: 1, serverName: 'radarr 1', url: '', apiKey: '' },
        ]),
      )

      render(
        <MemoryRouter>
          <AddModal
            onCancel={vi.fn()}
            onSuccess={vi.fn()}
            editData={buildRuleGroup({
              libraryId: 'movies',
              rules: [
                { section: 0, operator: null, firstVal: [Application.PLEX, 0] },
                { section: 1, operator, firstVal: [Application.RADARR, 0] },
                { section: 1, operator: next, firstVal: [Application.PLEX, 0] },
              ].map((rule, id) => ({
                id,
                ruleJson: JSON.stringify(rule),
                ruleGroupId: 1,
                isActive: true,
              })),
            })}
          />
        </MemoryRouter>,
      )
      const server = screen.getByLabelText('Radarr server *')
      fireEvent.change(server, { target: { value: '1' } })
      fireEvent.change(server, { target: { value: '' } })

      expect(vi.mocked(RuleCreator).mock.lastCall?.[0].editData?.rules).toEqual(
        [
          { section: 0, operator: null, firstVal: [Application.PLEX, 0] },
          { section: 1, operator: '0', firstVal: [Application.PLEX, 0] },
        ],
      )
    },
  )
})
