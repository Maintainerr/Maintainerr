import { MaintainerrLogger } from '../../logging/logs.service';
import { SettingsDataService } from '../../settings/settings-data.service';
import { buildEmailHtml } from '../email/emailHtml';
import { createEmailTransport } from '../email/emailTransport';
import { Notification } from '../entities/notification.entities';
import {
  NotificationAgentEmail,
  NotificationAgentKey,
  NotificationType,
} from '../notifications-interfaces';
import type { NotificationAgent, NotificationPayload } from './agent';

class EmailAgent implements NotificationAgent {
  public constructor(
    private readonly appSettings: SettingsDataService,
    private readonly settings: NotificationAgentEmail,
    private readonly logger: MaintainerrLogger,
    readonly notification: Notification,
  ) {
    logger.setContext(EmailAgent.name);
    this.notification = notification;
  }

  getNotification = () => this.notification;

  getSettings = () => this.settings;
  getIdentifier = () => NotificationAgentKey.EMAIL;

  public shouldSend(): boolean {
    const settings = this.getSettings();

    if (
      settings.enabled &&
      settings.options.emailFrom &&
      settings.options.emailTo &&
      settings.options.smtpHost &&
      settings.options.smtpPort
    ) {
      return true;
    }

    return false;
  }

  public async send(
    type: NotificationType,
    payload: NotificationPayload,
  ): Promise<string> {
    this.logger.log('Sending email notification');

    try {
      const { senderName, emailFrom, emailTo } = this.getSettings().options;
      await createEmailTransport(this.getSettings()).sendMail({
        from: { name: senderName, address: emailFrom },
        to: emailTo,
        subject: `[Maintainerr] - ${payload.subject}`.trim(),
        text: `Maintainerr\n\n${payload.message}`,
        html: buildEmailHtml(payload.message),
      });
    } catch (error) {
      const err = error as Error & { response?: { data?: unknown } };
      this.logger.error(
        `Error sending Email notification. Details: ${JSON.stringify({
          type: NotificationType[type],
          subject: payload.subject,
          response: err.response?.data,
        })}`,
        error,
      );

      return `Failure: ${err.message}`;
    }

    return 'Success';
  }
}

export default EmailAgent;
