// portal#3420: skeleton so the pins in app-attachments.test.ts fail on their assertions. Replaced by the real module.
export type AppLinkRow = {
  linkHandle: string;
  active: boolean;
  createdAt: string;
  app: { id: string; name: string; urn: string } | null;
  attachedByHandle: string | null;
  attachedById: string | null;
};
export type AppAttachments = { state: 'withheld' } | { state: 'failed' } | { state: 'ok'; rows: AppLinkRow[]; total: number };
export const MAX_ATTACHMENT_PAGES = 10;
export const MEMORY_APP_LINKS_QUERY = '';
export const DETACH_APP_ATTACHMENT_MUTATION = '';
export async function readAppAttachments(_client: unknown, _memoryRef: string): Promise<AppAttachments> {
  return { state: 'failed' };
}
export async function detachAppAttachment(_event: unknown): Promise<unknown> {
  return null;
}
