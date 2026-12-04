import { ActionItem, MeetingDTO, formatTimestamp } from '@meetmind/shared';

export interface WebhookExportResult {
  exportedCount: number;
  target: string;
  webhookStatus: number;
  payload: unknown;
}

export async function dispatchActionItemsWebhook(input: {
  webhookUrl: string;
  target: 'jira' | 'azure-devops' | 'generic';
  meeting: MeetingDTO;
  actionItems: ActionItem[];
}): Promise<WebhookExportResult> {
  const { webhookUrl, target, meeting, actionItems } = input;

  let payload: unknown;
  if (target === 'azure-devops') {
    payload = {
      eventType: 'meetmind.action_items.exported',
      meetingId: meeting.id,
      meetingTitle: meeting.title,
      workItems: actionItems.map((item) => ({
        op: 'add',
        type: 'Task',
        fields: {
          'System.Title': item.task,
          'System.Description': `Extracted by MeetMind at ${formatTimestamp(item.timestamp)} — "${item.quote}"`,
          'System.AssignedTo': item.owner || undefined,
          'Microsoft.VSTS.Scheduling.DueDate': item.deadline || undefined,
        },
      })),
    };
  } else if (target === 'jira') {
    payload = {
      source: 'meetmind',
      meetingId: meeting.id,
      meetingTitle: meeting.title,
      issues: actionItems.map((item) => ({
        fields: {
          summary: item.task.slice(0, 120),
          description: `Meeting: ${meeting.title}\nTimestamp: ${formatTimestamp(item.timestamp)}\nOwner: ${item.owner || 'Unassigned'}\nDeadline: ${item.deadline || 'None'}\nSource Quote: "${item.quote}"`,
          issuetype: { name: 'Task' },
        },
      })),
    };
  } else {
    payload = {
      event: 'meetmind.action_items',
      meetingId: meeting.id,
      meetingTitle: meeting.title,
      actionItems,
    };
  }

  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Webhook responded with ${response.status}: ${body || response.statusText}`);
  }

  return {
    exportedCount: actionItems.length,
    target,
    webhookStatus: response.status,
    payload,
  };
}
