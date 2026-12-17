import { z } from 'zod';

// portal#3420: remove the attachments of this memory to one App. The memory is the route's and the App is named only by
// the row's opaque handle, which is neither parsed nor trimmed: it goes to the server exactly as the row carried it.
export const detachAppAttachmentSchema = z.object({
  _kind: z.literal('detachAppAttachment').default('detachAppAttachment'),
  linkHandle: z.string().min(1).prefault(''),
});
