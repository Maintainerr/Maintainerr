import { rateLimitAwareHttp } from '../../api/lib/httpRetry';
import { MaintainerrLogger } from '../../logging/logs.service';
import { SettingsDataService } from '../../settings/settings-data.service';
import { Notification } from '../entities/notification.entities';
import {
  NotificationAgentKey,
  NotificationAgentNtfy,
  NotificationType,
} from '../notifications-interfaces';
import { hasNotificationType } from '../notifications.service';
import type { NotificationAgent, NotificationPayload } from './agent';
import { validateWebhookUrl } from './webhookUrl';

interface NtfyPayload {
  title: string;
  message: string;
}

/**
 * HTTP header values travel as Latin-1, so a title with accents or emoji would
 * arrive garbled. ntfy decodes RFC 2047 encoded words (`=?UTF-8?B?...?=`).
 */
export const encodeHeaderValue = (value: string): string =>
  value.split('').every((char) => char.charCodeAt(0) < 128)
    ? value
    : `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`;

class NtfyAgent implements NotificationAgent {
  public constructor(
    private readonly appSettings: SettingsDataService,
    private readonly settings: NotificationAgentNtfy,
    private readonly logger: MaintainerrLogger,
    readonly notification: Notification,
  ) {
    logger.setContext(NtfyAgent.name);
    this.notification = notification;
  }

  getNotification = () => this.notification;

  getSettings = () => this.settings;

  getIdentifier = () => NotificationAgentKey.NTFY;

  public shouldSend(): boolean {
    const settings = this.getSettings();

    if (settings.enabled && settings.options.url && settings.options.topic) {
      return true;
    }

    return false;
  }

  private getNotificationPayload(
    type: NotificationType,
    payload: NotificationPayload,
  ): NtfyPayload {
    const title = payload.subject;
    const message = payload.message ?? '';

    return {
      title,
      message,
    };
  }

  public async send(
    type: NotificationType,
    payload: NotificationPayload,
  ): Promise<string> {
    const settings = this.getSettings();

    if (!hasNotificationType(type, settings.types ?? [0])) {
      return 'Success';
    }

    const webhookUrl = validateWebhookUrl(settings.options.url);
    if (!webhookUrl.ok) {
      this.logger.error(
        `Webhook URL ${JSON.stringify(settings.options.url)} rejected: ${webhookUrl.reason}.`,
      );
      return `Failure: ${webhookUrl.reason}`;
    }

    this.logger.log('Sending Ntfy notification');

    try {
      // Trim trailing/leading slashes with the codebase's char idiom rather
      // than regex, then join the validated base URL to the topic.
      let baseUrl = webhookUrl.url;
      while (baseUrl.endsWith('/')) {
        baseUrl = baseUrl.slice(0, -1);
      }
      let topic = settings.options.topic;
      while (topic.startsWith('/')) {
        topic = topic.slice(1);
      }
      const endpoint = `${baseUrl}/${topic}`;
      const notificationPayload = this.getNotificationPayload(type, payload);
      const headers: Record<string, string> = {
        Title: encodeHeaderValue(notificationPayload.title),
        'Content-Type': 'text/plain; charset=utf-8',
      };

      if (settings.options.token) {
        headers.Authorization = `Bearer ${settings.options.token}`;
      }

      await rateLimitAwareHttp.post(endpoint, notificationPayload.message, {
        headers,
      });

      return 'Success';
    } catch (error) {
      const err = error as Error & { response?: { data?: unknown } };
      this.logger.error(
        `Error sending Ntfy notification. Details: ${JSON.stringify({
          type: NotificationType[type],
          subject: payload.subject,
          response: err.response?.data,
        })}`,
        error,
      );

      return `Failure: ${err.message}`;
    }
  }
}

export default NtfyAgent;
