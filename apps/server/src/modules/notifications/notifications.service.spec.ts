import { MaintainerrEvent } from '@maintainerr/contracts';
import { ServiceUnavailableException } from '@nestjs/common';
import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import fs from 'node:fs';
import { DataSource, EntitySchema } from 'typeorm';
import { createMediaItem, createMockLogger } from '../../../test/utils/data';
import { CollectionMedia } from '../collections/entities/collection_media.entities';
import {
  ALL_COLLECTIONS,
  CollectionMediaAddedDto,
  CollectionMediaRemovedDto,
} from '../events/events.dto';
import { RuleGroup } from '../rules/entities/rule-group.entities';
import {
  NotificationAgentKey,
  NotificationType,
} from './notifications-interfaces';
import type { NotificationPayload } from './agents/agent';
import { NotificationService } from './notifications.service';

const ABOUT_TO_BE_HANDLED =
  "⏰ Reminder: ''{media_title}''{requested_by} will be handled in {days, plural, one {{days} days} other {{days} days}}. If you want to keep it, make sure to take action before it's gone. Don’t miss out!";

describe('NotificationService', () => {
  const createService = (
    locale?: string,
    ruleGroupRepo: unknown = { findOne: jest.fn().mockResolvedValue(null) },
  ) => {
    const notificationRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    const mediaServerFactory = {
      getService: jest.fn().mockResolvedValue({
        getMetadata: jest.fn().mockResolvedValue({ title: 'Test Media' }),
      }),
    };

    const service = new NotificationService(
      notificationRepo as any,
      ruleGroupRepo as any,
      {} as any,
      { locale } as any,
      mediaServerFactory as any,
      createMockLogger() as any,
      { createLogger: jest.fn().mockReturnValue(createMockLogger()) } as any,
    );

    return { service, mediaServerFactory, notificationRepo };
  };

  it('sends a test through an agent that is not switched on yet', () => {
    const { service } = createService();

    const agent = service.createDummyTestAgent({
      agent: NotificationAgentKey.GOTIFY,
      name: 'Draft',
      enabled: false,
      types: [],
      aboutScale: 3,
      options: {
        agent: NotificationAgentKey.GOTIFY,
        url: 'http://gotify.local',
        token: 'token',
      },
    });

    expect(agent.shouldSend()).toBe(true);
  });

  it('renders a movie by title even when the server reports a parent (Emby/Jellyfin library folder)', async () => {
    // Emby/Jellyfin set parentId to the containing library folder for movies;
    // keying the title off parentId presence used to render them as
    // "undefined - season undefined". Branching on type fixes that.
    const mediaServerFactory = {
      getService: jest.fn().mockResolvedValue({
        getMetadata: jest.fn().mockResolvedValue({
          title: 'A Sample Movie',
          type: 'movie',
          parentId: 'lib-movies',
        }),
      }),
    };
    const service = new NotificationService(
      { find: jest.fn().mockResolvedValue([]) } as any,
      { findOne: jest.fn().mockResolvedValue(null) } as any,
      {} as any,
      {} as any,
      mediaServerFactory as any,
      createMockLogger() as any,
      { createLogger: jest.fn().mockReturnValue(createMockLogger()) } as any,
    );

    const content = await (service as any).transformMessageContent(
      "🖼️ Overlays applied in '{collection_name}'.\n\n{media_items}",
      [{ mediaServerId: '1' }, { mediaServerId: '2' }],
      'All Collections',
    );

    expect(content).toContain('* A Sample Movie');
    expect(content).not.toContain('season undefined');
  });

  describe('notification language', () => {
    // Not the real catalog: a better translation must not fail a test.
    const catalog = [
      ['Media Handled', 'Sujet'],
      [
        "✅ ''{media_title}'' has been handled by ''{collection_name}''.",
        '{collection_name} : {media_title}, {media_title}',
      ],
      ['{show} - season {season}', '{show} - saison {season}'],
      ['All Collections', 'Toutes'],
      [
        ABOUT_TO_BE_HANDLED,
        '{media_title} : {days, plural, one {{days} jour} other {{days} jours}}',
      ],
    ]
      .map(
        ([id, text]) =>
          `msgid ${JSON.stringify(id)}\nmsgstr ${JSON.stringify(text)}\n`,
      )
      .join('\n');
    const season = {
      mediaServerId: '1',
      metadata: createMediaItem({
        type: 'season',
        parentTitle: 'A Show',
        index: 2,
      }),
    };

    const send = async (
      locale: string,
      type: NotificationType,
      collectionName: string,
      dayAmount?: number,
      identifier?: { type: string; value: number },
      item: { mediaServerId: string } = season,
    ) => {
      const { service, mediaServerFactory } = createService(locale);
      mediaServerFactory.getService.mockResolvedValue({
        getMetadata: jest.fn().mockResolvedValue(undefined),
      });
      const sent = jest
        .spyOn(service as any, 'sendNotification')
        .mockResolvedValue(['Success']);
      await service.handleNotification(
        type,
        [item],
        collectionName,
        dayAmount,
        undefined,
        identifier,
      );
      return sent.mock.calls[0][1] as NotificationPayload;
    };

    beforeEach(() => {
      const read = fs.readFileSync;
      jest
        .spyOn(fs, 'readFileSync')
        .mockImplementation((file, options) =>
          String(file).endsWith('fr.po')
            ? catalog
            : String(file).endsWith('zh-Hant.po')
              ? ''
              : read(file, options),
        );
    });
    afterEach(() => jest.restoreAllMocks());

    it('translates the subject, the text and the title in it', async () => {
      const { subject, message } = await send(
        'fr',
        NotificationType.MEDIA_HANDLED,
        'Films',
      );

      expect([subject, message]).toEqual([
        'Sujet',
        'Films : A Show - saison 2, A Show - saison 2',
      ]);
    });

    it.each([
      [0, 'A Show - saison 2 : 0 jour'],
      [3, 'A Show - saison 2 : 3 jours'],
    ])('uses the plural of the language for %i', async (days, message) => {
      expect(
        await send('fr', NotificationType.MEDIA_ABOUT_TO_BE_HANDLED, '', days),
      ).toMatchObject({ message });
    });

    it.each([
      ['the label of a run over every collection', undefined, 'Toutes'],
      [
        'not a collection of that name',
        { type: 'collection', value: 1 },
        ALL_COLLECTIONS,
      ],
    ])('translates %s', async (_, identifier, name) => {
      const { message, extra } = await send(
        'fr',
        NotificationType.OVERLAY_APPLIED,
        ALL_COLLECTIONS,
        undefined,
        identifier,
      );

      expect(message).toContain(`in '${name}'`);
      expect(extra).toContainEqual({
        name: 'collectionName',
        value: ALL_COLLECTIONS,
      });
    });

    it.each([
      [
        'without a translation',
        'fr',
        NotificationType.OVERLAY_APPLIED,
        'Overlay Applied',
      ],
      [
        'in a language without a catalog',
        '../fr',
        NotificationType.MEDIA_HANDLED,
        'Media Handled',
      ],
    ])('stays English %s', async (_, locale, type, subject) => {
      expect(await send(locale, type, 'Films')).toMatchObject({ subject });
    });

    // Chinese has one plural form, which would pick "1 items".
    it('uses the English plural in English text', async () => {
      const { message } = await send(
        'zh-Hant',
        NotificationType.OVERLAY_APPLIED,
        'Films',
        undefined,
        undefined,
        { mediaServerId: 'gone' },
      );

      expect(message).toContain('1 item that no longer exists');
    });
  });

  describe('requester in the pre-deletion warning', () => {
    const aboutToBeHandled = (service: NotificationService) =>
      (service as any).getContent(
        NotificationType.MEDIA_ABOUT_TO_BE_HANDLED,
        false,
      ).message as string;

    it('names the requester on a single item', async () => {
      const { service } = createService();

      const content = await (service as any).transformMessageContent(
        aboutToBeHandled(service),
        [{ mediaServerId: '1', requestedBy: ['alice'] }],
        undefined,
        3,
      );

      expect(content).toContain("'Test Media' (requested by alice)");
      expect(content).toContain('will be handled in 3 days');
    });

    it('drops the clause entirely when nobody requested the item', async () => {
      const { service } = createService();

      const content = await (service as any).transformMessageContent(
        aboutToBeHandled(service),
        [{ mediaServerId: '1' }],
        undefined,
        3,
      );

      expect(content).toContain("'Test Media' will be handled in 3 days");
      // A raw placeholder must never reach a user.
      expect(content).not.toContain('{requested_by}');
      expect(content).not.toContain('requested by');
    });

    it('attributes each item separately in a batch', async () => {
      const getMetadata = jest
        .fn()
        .mockResolvedValueOnce({ title: 'First Title', type: 'movie' })
        .mockResolvedValueOnce({ title: 'Second Title', type: 'movie' });
      const mediaServerFactory = {
        getService: jest.fn().mockResolvedValue({ getMetadata }),
      };
      const service = new NotificationService(
        { find: jest.fn().mockResolvedValue([]) } as any,
        { findOne: jest.fn().mockResolvedValue(null) } as any,
        {} as any,
        {} as any,
        mediaServerFactory as any,
        createMockLogger() as any,
        { createLogger: jest.fn().mockReturnValue(createMockLogger()) } as any,
      );

      const content = await (service as any).transformMessageContent(
        (service as any).getContent(
          NotificationType.MEDIA_ABOUT_TO_BE_HANDLED,
          true,
        ).message,
        [
          { mediaServerId: '1', requestedBy: ['alice'] },
          { mediaServerId: '2' },
        ],
        undefined,
        3,
      );

      expect(content).toContain('* First Title (requested by alice)');
      expect(content).toContain('* Second Title');
      expect(content).not.toContain('Second Title (requested by');
      expect(content).not.toContain('{requested_by}');
    });

    it('still names the requester when the media server is unavailable', async () => {
      // The requester came from Seerr, so an outage must not leak a raw token.
      const mediaServerFactory = {
        getService: jest
          .fn()
          .mockRejectedValue(new ServiceUnavailableException()),
      };
      const service = new NotificationService(
        { find: jest.fn().mockResolvedValue([]) } as any,
        { findOne: jest.fn().mockResolvedValue(null) } as any,
        {} as any,
        {} as any,
        mediaServerFactory as any,
        createMockLogger() as any,
        { createLogger: jest.fn().mockReturnValue(createMockLogger()) } as any,
      );

      const content = await (service as any).transformMessageContent(
        aboutToBeHandled(service),
        [{ mediaServerId: '1', requestedBy: ['alice'] }],
        undefined,
        3,
      );

      expect(content).toContain('(requested by alice)');
      expect(content).not.toContain('{requested_by}');
    });
  });

  describe('media items on the wire', () => {
    it('carries the identity an external workflow needs, and nothing else', async () => {
      const { service } = createService();
      const sendNotification = jest
        .spyOn(service, 'sendNotification')
        .mockResolvedValue(undefined);

      await service.handleNotification(
        NotificationType.MEDIA_ABOUT_TO_BE_HANDLED,
        [
          {
            mediaServerId: '1',
            metadata: createMediaItem({
              title: 'A Sample Movie',
              type: 'movie',
              providerIds: { imdb: ['tt0111161'], tmdb: ['278'], tvdb: [] },
            }),
            requestedBy: ['alice'],
          },
          { mediaServerId: '2' },
        ],
        undefined,
        3,
      );

      const payload = sendNotification.mock.calls[0][1];
      const mediaItems = JSON.parse(
        payload.extra!.find((e) => e.name === 'mediaItems')!.value,
      );

      expect(mediaItems).toEqual([
        {
          mediaServerId: '1',
          type: 'movie',
          title: 'A Sample Movie',
          providerIds: { imdb: ['tt0111161'], tmdb: ['278'], tvdb: [] },
          requestedBy: ['alice'],
        },
        { mediaServerId: '2' },
      ]);
    });

    it('titles an item on the wire exactly as the message does', async () => {
      const { service } = createService();
      const sendNotification = jest
        .spyOn(service, 'sendNotification')
        .mockResolvedValue(undefined);

      await service.handleNotification(
        NotificationType.MEDIA_HANDLED,
        [
          {
            mediaServerId: '1',
            metadata: createMediaItem({
              type: 'season',
              parentTitle: 'Sample Series',
              title: 'Season 1',
              index: 1,
            }),
          },
          // Jellyfin files an unnumbered season under "Season Unknown"; naming
          // it beats rendering "season undefined".
          {
            mediaServerId: '2',
            metadata: createMediaItem({
              type: 'season',
              parentTitle: 'Sample Series',
              title: 'Season Unknown',
              index: undefined,
            }),
          },
          {
            mediaServerId: '3',
            metadata: createMediaItem({
              type: 'episode',
              grandparentTitle: 'Sample Series',
              title: 'A Sample Episode',
              index: undefined,
              parentIndex: undefined,
            }),
          },
          // A sports library names the episode after the show already.
          {
            mediaServerId: '4',
            metadata: createMediaItem({
              type: 'episode',
              grandparentTitle: 'Sample Series',
              title: 'Sample Series - S2026E01 - A Sample Event',
              index: undefined,
              parentIndex: undefined,
            }),
          },
        ],
        'A Sample Collection',
      );

      const payload = sendNotification.mock.calls[0][1];
      const mediaItems: { title: string }[] = JSON.parse(
        payload.extra!.find((e) => e.name === 'mediaItems')!.value,
      );

      expect(mediaItems.map((item) => item.title)).toEqual([
        'Sample Series - season 1',
        'Sample Series - Season Unknown',
        'Sample Series - A Sample Episode',
        'Sample Series - S2026E01 - A Sample Event',
      ]);
      for (const { title } of mediaItems) {
        expect(payload.message).toContain(`* ${title}`);
      }
    });
  });

  describe('media handled title snapshot (#3249)', () => {
    it('renders the pre-resolved title without a live lookup when the item is gone', async () => {
      // A delete action removes the item from the media server, so a live
      // lookup returns undefined. The snapshot captured before handling is what
      // keeps the title in the message instead of the generic fallback.
      const getMetadata = jest.fn().mockResolvedValue(undefined);
      const mediaServerFactory = {
        getService: jest.fn().mockResolvedValue({ getMetadata }),
      };
      const service = new NotificationService(
        { find: jest.fn().mockResolvedValue([]) } as any,
        { findOne: jest.fn().mockResolvedValue(null) } as any,
        {} as any,
        {} as any,
        mediaServerFactory as any,
        createMockLogger() as any,
        { createLogger: jest.fn().mockReturnValue(createMockLogger()) } as any,
      );

      const content = await (service as any).transformMessageContent(
        "✅ ''{media_title}'' has been handled by ''{collection_name}''.",
        [
          {
            mediaServerId: '1',
            metadata: { title: 'A Sample Movie', type: 'movie' },
          },
        ],
        'My Collection',
      );

      expect(content).toBe(
        "✅ 'A Sample Movie' has been handled by 'My Collection'.",
      );
      // The snapshot is used directly; the (post-delete, failing) title lookup
      // is never attempted.
      expect(getMetadata).not.toHaveBeenCalled();
    });

    it('still reports a genuinely unknown item when neither snapshot nor lookup resolves', async () => {
      const mediaServerFactory = {
        getService: jest.fn().mockResolvedValue({
          getMetadata: jest.fn().mockResolvedValue(undefined),
        }),
      };
      const service = new NotificationService(
        { find: jest.fn().mockResolvedValue([]) } as any,
        { findOne: jest.fn().mockResolvedValue(null) } as any,
        {} as any,
        {} as any,
        mediaServerFactory as any,
        createMockLogger() as any,
        { createLogger: jest.fn().mockReturnValue(createMockLogger()) } as any,
      );

      const content = await (service as any).transformMessageContent(
        "✅ ''{media_title}'' has been handled by ''{collection_name}''.",
        [{ mediaServerId: '1' }],
        'My Collection',
      );

      expect(content).toBe(
        "✅ '1 item that no longer exists in the media server' has been handled by 'My Collection'.",
      );
    });
  });

  describe('collection handling failed message', () => {
    it('drops the collection clause when there is no collection context', async () => {
      const { service } = createService();

      const { message } = (service as any).getContent(
        NotificationType.COLLECTION_HANDLING_FAILED,
        false,
      );
      const content = await (service as any).transformMessageContent(message);

      expect(content).toBe(
        "⚠️ Couldn't finish handling one or more items. Check the Maintainerr logs for details.",
      );
      expect(content).not.toContain('{collection_name}');
    });
  });

  describe('rule batch dedupe', () => {
    const setBatch = (service: NotificationService, active: boolean) => {
      (service as any).ruleQueueStatusChanged({
        type: MaintainerrEvent.RuleHandlerQueue_StatusUpdated,
        data: { processingQueue: active },
      });
    };

    const addedDto = (
      collectionName: string,
      ids: string[],
    ): CollectionMediaAddedDto =>
      new CollectionMediaAddedDto(
        ids.map((mediaServerId) => ({ mediaServerId })),
        collectionName,
        { type: 'collection', value: 1 },
        1,
        7,
      );

    const removedDto = (
      collectionName: string,
      ids: string[],
    ): CollectionMediaRemovedDto =>
      new CollectionMediaRemovedDto(
        ids.map((mediaServerId) => ({ mediaServerId })),
        collectionName,
        { type: 'collection', value: 1 },
        1,
        7,
      );

    it('collapses sibling-rule notifications for the same item within a batch', async () => {
      const { service } = createService();
      const handle = jest
        .spyOn(service, 'handleNotification')
        .mockResolvedValue('Success' as any);

      setBatch(service, true);
      await (service as any).collectionMediaAdded(addedDto('Shared', ['m1']));
      await (service as any).collectionMediaAdded(addedDto('Shared', ['m1']));

      expect(handle).toHaveBeenCalledTimes(1);
      expect(handle).toHaveBeenCalledWith(
        NotificationType.MEDIA_ADDED_TO_COLLECTION,
        [{ mediaServerId: 'm1' }],
        'Shared',
        7,
        undefined,
        { type: 'collection', value: 1 },
      );
    });

    it('forwards only the items not already seen in the batch', async () => {
      const { service } = createService();
      const handle = jest
        .spyOn(service, 'handleNotification')
        .mockResolvedValue('Success' as any);

      setBatch(service, true);
      await (service as any).collectionMediaAdded(
        addedDto('Shared', ['m1', 'm2']),
      );
      await (service as any).collectionMediaAdded(
        addedDto('Shared', ['m1', 'm3']),
      );

      expect(handle).toHaveBeenCalledTimes(2);
      expect(handle.mock.calls[1][1]).toEqual([{ mediaServerId: 'm3' }]);
    });

    it('treats added and removed as independent dedupe keys', async () => {
      const { service } = createService();
      const handle = jest
        .spyOn(service, 'handleNotification')
        .mockResolvedValue('Success' as any);

      setBatch(service, true);
      await (service as any).collectionMediaAdded(addedDto('Shared', ['m1']));
      await (service as any).collectionMediaRemoved(
        removedDto('Shared', ['m1']),
      );

      expect(handle).toHaveBeenCalledTimes(2);
    });

    it('does not dedupe across batches', async () => {
      const { service } = createService();
      const handle = jest
        .spyOn(service, 'handleNotification')
        .mockResolvedValue('Success' as any);

      setBatch(service, true);
      await (service as any).collectionMediaAdded(addedDto('Shared', ['m1']));
      setBatch(service, false);
      setBatch(service, true);
      await (service as any).collectionMediaAdded(addedDto('Shared', ['m1']));

      expect(handle).toHaveBeenCalledTimes(2);
    });

    it('does not dedupe when no batch is active', async () => {
      const { service } = createService();
      const handle = jest
        .spyOn(service, 'handleNotification')
        .mockResolvedValue('Success' as any);

      await (service as any).collectionMediaAdded(addedDto('Shared', ['m1']));
      await (service as any).collectionMediaAdded(addedDto('Shared', ['m1']));

      expect(handle).toHaveBeenCalledTimes(2);
    });

    it('records seen items synchronously to avoid handler-interleaving races', async () => {
      const { service } = createService();
      let resolveFirst: () => void;
      const firstHandled = new Promise<void>((resolve) => {
        resolveFirst = resolve;
      });
      const handle = jest
        .spyOn(service, 'handleNotification')
        .mockImplementationOnce(async () => {
          await firstHandled;
          return 'Success' as any;
        })
        .mockResolvedValue('Success' as any);

      setBatch(service, true);
      const first = (service as any).collectionMediaAdded(
        addedDto('Shared', ['m1']),
      );
      const second = (service as any).collectionMediaAdded(
        addedDto('Shared', ['m1']),
      );
      resolveFirst!();
      await Promise.all([first, second]);

      expect(handle).toHaveBeenCalledTimes(1);
    });
  });

  describe('collection handler run batching', () => {
    const removedDto = (
      collectionId: number,
      collectionName: string,
      ids: string[],
    ) =>
      new CollectionMediaRemovedDto(
        ids.map((mediaServerId) => ({ mediaServerId })),
        collectionName,
        { type: 'collection', value: collectionId },
        collectionId,
        7,
      );

    const runRemovals = async (
      service: NotificationService,
      dtos: CollectionMediaRemovedDto[],
    ) => {
      (service as any).collectionHandlerStarted();
      for (const dto of dtos) {
        await (service as any).collectionMediaRemoved(dto);
      }
      await (service as any).collectionHandlerFinished();
    };

    it('sends one notification per collection, per run', async () => {
      const { service } = createService();
      const handle = jest
        .spyOn(service, 'handleNotification')
        .mockResolvedValue('Success' as any);

      await runRemovals(service, [
        removedDto(1, 'Stale Movies', ['m1']),
        removedDto(1, 'Stale Movies', ['m2']),
        removedDto(2, 'Stale Shows', ['s1']),
      ]);
      // A second run must not resend the first one's items.
      await runRemovals(service, [removedDto(1, 'Stale Movies', ['m3'])]);

      expect(handle).toHaveBeenCalledTimes(3);
      expect(handle).toHaveBeenNthCalledWith(
        1,
        NotificationType.MEDIA_REMOVED_FROM_COLLECTION,
        [{ mediaServerId: 'm1' }, { mediaServerId: 'm2' }],
        'Stale Movies',
        7,
        undefined,
        { type: 'collection', value: 1 },
      );
      expect(handle.mock.calls[1][1]).toEqual([{ mediaServerId: 's1' }]);
      expect(handle.mock.calls[2][1]).toEqual([{ mediaServerId: 'm3' }]);
    });

    it('sends immediately outside a run', async () => {
      const { service } = createService();
      const handle = jest
        .spyOn(service, 'handleNotification')
        .mockResolvedValue('Success' as any);

      await (service as any).collectionMediaRemoved(
        removedDto(1, 'Stale Movies', ['m1']),
      );

      expect(handle).toHaveBeenCalledTimes(1);
    });
  });

  describe('update available notification', () => {
    const releaseUrl =
      'https://github.com/Maintainerr/Maintainerr/releases/tag/v3.19.0';

    it('carries both versions, the release page and the upgrade guide', async () => {
      const { service, mediaServerFactory } = createService();
      const sendNotification = jest
        .spyOn(service, 'sendNotification')
        .mockResolvedValue(['Success']);

      await expect(
        service.handleUpdateAvailableNotification(
          '3.18.0',
          '3.19.0',
          releaseUrl,
        ),
      ).resolves.toBe(true);

      expect(sendNotification).toHaveBeenCalledWith(
        NotificationType.UPDATE_AVAILABLE,
        {
          subject: 'Update Available',
          message:
            "📦 Maintainerr 3.19.0 is available. You're running 3.18.0." +
            `\n\nRelease notes: ${releaseUrl}` +
            '\n\nHow to update: https://docs.maintainerr.info/installation/#updating',
          extra: [
            { name: 'currentVersion', value: '3.18.0' },
            { name: 'newVersion', value: '3.19.0' },
            { name: 'releaseUrl', value: releaseUrl },
          ],
        },
      );
      expect(mediaServerFactory.getService).not.toHaveBeenCalled();
    });

    it('drops the release clause for a build with no release page', async () => {
      const { service } = createService();
      const sendNotification = jest
        .spyOn(service, 'sendNotification')
        .mockResolvedValue(['Success']);

      await service.handleUpdateAvailableNotification(
        'main-bd8a1e0',
        'main-fffffff',
      );

      const message = sendNotification.mock.calls[0][1].message;
      // A raw placeholder must never reach a user.
      expect(message).not.toContain('{release_notes}');
      expect(message).not.toContain('Release notes:');
      expect(message).toContain(
        'How to update: https://docs.maintainerr.info/installation/#updating',
      );
    });

    it('reports whether an agent actually took it', async () => {
      const { service } = createService();
      jest
        .spyOn(service, 'sendNotification')
        .mockResolvedValue([
          'Failure: connect ETIMEDOUT',
          'Agent is not allowed to send this message.',
        ]);

      await expect(
        service.handleUpdateAvailableNotification('3.18.0', '3.19.0'),
      ).resolves.toBe(false);
    });
  });

  it('says that a rule run has finished, unless no rule ran', async () => {
    const { service } = createService();
    const send = jest.fn();
    const types = [NotificationType.RULE_RUN_FINISHED];
    const module = await Test.createTestingModule({
      imports: [EventEmitterModule.forRoot()],
      providers: [{ provide: 'service', useValue: service }],
    }).compile();
    await module.init();
    service.registerAgents(
      [{ shouldSend: () => true, getSettings: () => ({ types }), send }] as any,
      true,
    );
    const events = module.get(EventEmitter2);
    const runQueue = async (...handlerEvents: MaintainerrEvent[]) => {
      send.mockClear();
      const status = MaintainerrEvent.RuleHandlerQueue_StatusUpdated;
      await events.emitAsync(status, { data: { processingQueue: true } });
      for (const event of handlerEvents) await events.emitAsync(event, {});
      await events.emitAsync(status, { data: { processingQueue: false } });
      return send.mock.calls.map(([, { message }]) => message);
    };
    const { RuleHandler_Progressed, RuleHandler_Finished } = MaintainerrEvent;

    // Cancelled, or the media server went away, before it began.
    expect(await runQueue(RuleHandler_Finished)).toEqual([]);
    expect(
      await runQueue(
        RuleHandler_Progressed,
        RuleHandler_Finished,
        RuleHandler_Progressed,
        RuleHandler_Finished,
      ),
    ).toEqual(['🏁 The rule run has finished.']);
    // The media server is away, and the queue is dropped.
    expect(await runQueue()).toEqual([]);

    await module.close();
  });

  it('lists what the collections of the active rule groups hold after a rule run', async () => {
    const id = { type: 'integer', primary: true, generated: true } as const;
    const dataSource = await new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      synchronize: true,
      // Mirrored, as the real entities bring the whole relation graph.
      entities: [
        new EntitySchema<any>({
          name: 'RuleGroup',
          target: RuleGroup,
          tableName: 'rule_group',
          columns: { id, isActive: { type: 'boolean' } },
          relations: {
            collection: {
              type: 'one-to-one',
              target: 'Collection',
              joinColumn: true,
              cascade: true,
            },
          },
        }),
        new EntitySchema<any>({
          name: 'Collection',
          tableName: 'collection',
          columns: { id, title: { type: 'varchar' } },
        }),
        new EntitySchema<any>({
          name: 'CollectionMedia',
          target: CollectionMedia,
          tableName: 'collection_media',
          columns: { id, collectionId: { type: 'integer' } },
        }),
      ],
    }).initialize();

    try {
      const ruleGroupRepo = dataSource.getRepository(RuleGroup);
      const addGroup = async (
        title: string,
        items: number,
        isActive = true,
      ) => {
        const { collection } = await ruleGroupRepo.save({
          isActive,
          collection: { title },
        } as any);
        await dataSource.getRepository(CollectionMedia).insert(
          Array.from({ length: items }, () => ({
            collectionId: collection.id,
          })),
        );
      };
      await addGroup('Watched movies', 2);
      await addGroup('Old shows', 1);
      await addGroup('Never watched', 0);
      await addGroup('Switched off', 3, false);

      const { service } = createService(undefined, ruleGroupRepo);
      const send = jest.fn();
      const types = [NotificationType.RULE_RUN_FINISHED];
      service.registerAgents(
        [
          { shouldSend: () => true, getSettings: () => ({ types }), send },
        ] as any,
        true,
      );
      await service.handleNotification(NotificationType.RULE_RUN_FINISHED);

      expect(send.mock.calls[0][1].message).toBe(
        '🏁 The rule run has finished.\n\n' +
          '* Never watched: 0 items \n* Old shows: 1 item \n* Watched movies: 2 items',
      );
    } finally {
      await dataSource.destroy();
    }
  });

  it('does not read the collections after a rule run when no agent wants to know', async () => {
    const ruleGroupRepo = { createQueryBuilder: jest.fn() };
    const { service } = createService(undefined, ruleGroupRepo);
    const types = [NotificationType.UPDATE_AVAILABLE];
    service.registerAgents(
      [{ shouldSend: () => true, getSettings: () => ({ types }) }] as any,
      true,
    );

    await service.handleNotification(NotificationType.RULE_RUN_FINISHED);

    expect(ruleGroupRepo.createQueryBuilder).not.toHaveBeenCalled();
  });

  describe('registerConfiguredAgents', () => {
    it('keeps the registered agents when the configurations cannot be read', async () => {
      const { service, notificationRepo } = createService();
      const agent = { getNotification: () => ({ id: 1 }) };
      service.registerAgents([agent as any], true);
      notificationRepo.find.mockRejectedValue(new Error('database is locked'));

      await service.registerConfiguredAgents(true);

      expect(service.getActiveAgents()).toEqual([agent]);
    });
  });

  describe('hasSubscribers', () => {
    const agentWith = (types: number[], enabled = true) => ({
      shouldSend: () => enabled,
      getSettings: () => ({ types }),
    });

    it('reports whether any agent would deliver the type', () => {
      const { service } = createService();

      service.registerAgents(
        [
          agentWith([NotificationType.MEDIA_HANDLED]) as any,
          agentWith([NotificationType.UPDATE_AVAILABLE]) as any,
        ],
        true,
      );

      expect(service.hasSubscribers(NotificationType.UPDATE_AVAILABLE)).toBe(
        true,
      );
      expect(service.hasSubscribers(NotificationType.OVERLAY_APPLIED)).toBe(
        false,
      );
    });

    it('ignores an agent that cannot send', () => {
      const { service } = createService();

      service.registerAgents(
        [agentWith([NotificationType.UPDATE_AVAILABLE], false) as any],
        true,
      );

      expect(service.hasSubscribers(NotificationType.UPDATE_AVAILABLE)).toBe(
        false,
      );
    });
  });
});
