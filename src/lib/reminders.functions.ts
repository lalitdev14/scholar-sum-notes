import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { ReminderSettings } from "@/lib/reminders";

/** What the reminders card needs (never any key or other device's endpoint). */
export type ReminderStatus = {
  /** False when the server has no VAPID keys (reminders can't be sent). */
  configured: boolean;
  settings: ReminderSettings;
  /** Whether this device's subscription (the endpoint passed in) is saved for this student. */
  thisDevice: boolean;
  /** How many devices the student has reminders on for. */
  devices: number;
};

const Endpoint = z.string().url().max(2000);
const StatusInput = z.object({ endpoint: Endpoint.nullable().default(null) });
const SubscribeInput = z.object({
  endpoint: Endpoint,
  keys: z.object({
    p256dh: z.string().min(1).max(200),
    auth: z.string().min(1).max(100),
  }),
  userAgent: z.string().max(500).default(""),
});
const EndpointInput = z.object({ endpoint: Endpoint });
const SettingsInput = z.object({
  classes: z.boolean().optional(),
  meetings: z.boolean().optional(),
});

export const getReminderStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => StatusInput.parse(input ?? {}))
  .handler(async ({ data, context }): Promise<ReminderStatus> => {
    const rs = await import("./reminders.server");
    const { isPushConfigured } = await import("./push.server");
    const [settings, devices, thisDevice] = await Promise.all([
      rs.loadSettings(context.userId),
      rs.countSubscriptions(context.userId),
      data.endpoint ? rs.hasSubscription(context.userId, data.endpoint) : Promise.resolve(false),
    ]);
    return { configured: isPushConfigured(), settings, thisDevice, devices };
  });

/** Saves this device's push subscription for the signed-in student. */
export const savePushSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SubscribeInput.parse(input))
  .handler(async ({ data, context }) => {
    const { isAllowedEndpoint, isPushConfigured } = await import("./push.server");
    if (!isPushConfigured()) throw new Error("Reminders aren't set up on this server yet.");
    if (!isAllowedEndpoint(data.endpoint)) {
      throw new Error("This browser's push service isn't supported.");
    }
    const rs = await import("./reminders.server");
    await rs.saveSubscription(
      context.userId,
      { endpoint: data.endpoint, p256dh: data.keys.p256dh, auth: data.keys.auth },
      data.userAgent,
    );
    return { ok: true };
  });

/** Removes this device's subscription (turn off / sign out). Other devices keep theirs. */
export const deletePushSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => EndpointInput.parse(input))
  .handler(async ({ data, context }) => {
    const rs = await import("./reminders.server");
    await rs.deleteSubscription(context.userId, data.endpoint);
    return { ok: true };
  });

export const saveReminderSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => SettingsInput.parse(input ?? {}))
  .handler(async ({ data, context }): Promise<ReminderSettings> => {
    const rs = await import("./reminders.server");
    return rs.saveSettings(context.userId, data);
  });

/** Sends a test notification to this device only. */
export const sendTestNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => EndpointInput.parse(input))
  .handler(async ({ data, context }) => {
    const rs = await import("./reminders.server");
    const result = await rs.sendTestToDevice(context.userId, data.endpoint);
    return { result };
  });
