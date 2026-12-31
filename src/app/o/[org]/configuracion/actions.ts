"use server";

import { revalidatePath } from "next/cache";
import { runAction, type ActionResult } from "@/lib/action";
import { requireOrganization } from "@/lib/session";
import { holidaySchema, hoursSchema, idSchema, slaSettingsSchema } from "@/lib/validation";
import {
  addHoliday,
  removeHoliday,
  saveSlaSettings,
  saveTimes,
  type Times,
} from "@/modules/sla/service";
import { PRIORITIES } from "@/modules/tickets/rules";

function configure(slug: string, fn: (orgId: string, userId: string) => Promise<ActionResult>) {
  return runAction(async () => {
    const { user, org } = await requireOrganization(slug);
    const result = await fn(org.id, user.id);
    revalidatePath(`/o/${org.slug}`, "layout");
    return result;
  });
}

const readTimes = (data: FormData): Times =>
  Object.fromEntries(
    PRIORITIES.map((priority) => [
      priority,
      {
        responseMinutes: hoursSchema.parse(data.get(`response-${priority}`) ?? ""),
        resolutionMinutes: hoursSchema.parse(data.get(`resolution-${priority}`) ?? ""),
      },
    ]),
  ) as Times;

export async function saveSettingsAction(slug: string, data: FormData) {
  return configure(slug, async (orgId, userId) => {
    const settings = slaSettingsSchema.parse({
      ...Object.fromEntries(data),
      workDays: data.getAll("workDays"),
    });
    await saveSlaSettings(orgId, userId, settings);
    return { message: "Horario guardado." };
  });
}

export async function saveGeneralTimesAction(slug: string, data: FormData) {
  return configure(slug, async (orgId, userId) => {
    await saveTimes(orgId, userId, null, readTimes(data));
    return { message: "Tiempos guardados." };
  });
}

export async function saveAreaTimesAction(slug: string, areaId: string, data: FormData) {
  return configure(slug, async (orgId, userId) => {
    await saveTimes(orgId, userId, idSchema.parse(areaId), readTimes(data));
    return { message: "Tiempos del área guardados." };
  });
}

export async function resetAreaTimesAction(slug: string, areaId: string) {
  return configure(slug, async (orgId, userId) => {
    await saveTimes(orgId, userId, idSchema.parse(areaId), null);
    return {};
  });
}

export async function addHolidayAction(slug: string, data: FormData) {
  return configure(slug, async (orgId, userId) => {
    await addHoliday(orgId, userId, holidaySchema.parse(Object.fromEntries(data)));
    return { reset: true };
  });
}

export async function removeHolidayAction(slug: string, date: string) {
  return configure(slug, async (orgId, userId) => {
    await removeHoliday(orgId, userId, holidaySchema.shape.date.parse(date));
    return {};
  });
}
