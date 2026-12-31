import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Checkbox, Field, Panel, Select } from "@/components/ui";
import { can } from "@/lib/permissions";
import { requireOrganization } from "@/lib/session";
import { getSlaConfiguration, type Times } from "@/modules/sla/service";
import { PRIORITIES, PRIORITY_LABELS } from "@/modules/tickets/rules";
import {
  addHolidayAction,
  removeHolidayAction,
  resetAreaTimesAction,
  saveAreaTimesAction,
  saveGeneralTimesAction,
  saveSettingsAction,
} from "./actions";

export const metadata: Metadata = { title: "Configuración" };

const DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

const toTime = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

const toHours = (minutes: number | null) =>
  minutes === null ? "" : String(+(minutes / 60).toFixed(2));

export default async function SettingsPage({ params }: PageProps<"/o/[org]/configuracion">) {
  const { user, org } = await requireOrganization((await params).org);
  if (!can(org.role, "settings:manage")) notFound();
  const { settings, general, areas, holidays } = await getSlaConfiguration(org.id, user.id);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 py-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Configuración</h1>
        <p className="text-muted">
          Los cambios aplican a los tickets nuevos. Los que ya existen conservan sus límites.
        </p>
      </div>
      <div className="grid items-start gap-6 md:grid-cols-2">
        <Panel title="Horario de atención">
          <ActionForm
            action={saveSettingsAction.bind(null, org.slug)}
            submitLabel="Guardar horario"
          >
            <Checkbox
              label="Medir tiempos de atención"
              name="enabled"
              defaultChecked={settings.enabled}
              hint="Sin esto no hay límites ni avisos de vencimiento."
            />
            <Select label="Zona horaria" name="timeZone" defaultValue={settings.timeZone}>
              {Intl.supportedValuesOf("timeZone").map((zone) => (
                <option key={zone} value={zone}>
                  {zone.replaceAll("_", " ")}
                </option>
              ))}
            </Select>
            <Checkbox
              label="Atención las 24 horas, todos los días"
              name="alwaysOpen"
              defaultChecked={settings.alwaysOpen}
              hint="Ignora los días y horas de abajo. Los días festivos sí se descuentan."
            />
            <fieldset>
              <legend className="text-sm font-medium">Días laborales</legend>
              <div className="grid grid-cols-2 gap-x-4">
                {DAYS.map((day, index) => (
                  <Checkbox
                    key={day}
                    label={day}
                    name="workDays"
                    value={index + 1}
                    defaultChecked={settings.workDays.includes(index + 1)}
                  />
                ))}
              </div>
            </fieldset>
            <div className="grid grid-cols-2 gap-4">
              <Field
                label="Entrada"
                name="opensAt"
                type="time"
                required
                defaultValue={toTime(settings.opensAt)}
              />
              <Field
                label="Salida"
                name="closesAt"
                type="time"
                required
                defaultValue={toTime(settings.closesAt)}
              />
            </div>
            <Field
              label="Avisar antes de vencer (minutos laborales)"
              name="warnMinutes"
              type="number"
              min={0}
              step={1}
              required
              defaultValue={settings.warnMinutes}
              hint="Con 0 no se envía aviso previo."
            />
          </ActionForm>
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel title="Tiempos generales">
            <ActionForm
              action={saveGeneralTimesAction.bind(null, org.slug)}
              submitLabel="Guardar tiempos"
            >
              <TimesFields times={general} />
            </ActionForm>
          </Panel>

          <Panel title="Días festivos">
            {holidays.length === 0 && <p>El reloj no avanza en las fechas que agregues.</p>}
            <ul className="flex flex-col divide-y divide-line">
              {holidays.map((h) => (
                <li key={h.date} className="flex flex-wrap items-center justify-between gap-3 py-2">
                  <span>
                    {new Date(`${h.date}T00:00:00Z`).toLocaleDateString("es-MX", {
                      timeZone: "UTC",
                      dateStyle: "long",
                    })}
                    {h.name && <span className="text-muted"> · {h.name}</span>}
                  </span>
                  <ActionForm
                    className="flex flex-col gap-2"
                    variant="secondary"
                    action={removeHolidayAction.bind(null, org.slug, h.date)}
                    submitLabel="Quitar"
                  />
                </li>
              ))}
            </ul>
            <ActionForm
              action={addHolidayAction.bind(null, org.slug)}
              submitLabel="Agregar día"
              variant="secondary"
            >
              <Field label="Fecha" name="date" type="date" required />
              <Field label="Motivo (opcional)" name="name" maxLength={100} />
            </ActionForm>
          </Panel>
        </div>

        <div className="md:col-span-2">
          <Panel title="Tiempos por área">
            <p className="text-muted">Un área sin tiempos propios usa los generales.</p>
            <ul className="flex flex-col divide-y divide-line">
              {areas.map((area) => (
                <li key={area.id} className="py-3">
                  <details>
                    <summary className="cursor-pointer">
                      {area.name}
                      <span className="text-muted">
                        {" "}
                        · {area.isOwn ? "Tiempos propios" : "Usa los generales"}
                      </span>
                    </summary>
                    <div className="flex max-w-lg flex-col gap-3 pt-3">
                      <ActionForm
                        key={String(area.isOwn)}
                        action={saveAreaTimesAction.bind(null, org.slug, area.id)}
                        submitLabel={`Guardar para ${area.name}`}
                        variant="secondary"
                      >
                        <TimesFields times={area.times} />
                      </ActionForm>
                      {area.isOwn && (
                        <ActionForm
                          action={resetAreaTimesAction.bind(null, org.slug, area.id)}
                          submitLabel="Volver a los generales"
                          variant="secondary"
                        />
                      )}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </main>
  );
}

function TimesFields({ times }: { times: Times }) {
  return (
    <>
      <p className="text-sm text-muted">En horas laborales. Deja vacío lo que no quieras medir.</p>
      {PRIORITIES.toReversed().map((priority) => (
        <fieldset key={priority}>
          <legend className="pb-1 font-medium">{PRIORITY_LABELS[priority]}</legend>
          <div className="grid grid-cols-2 gap-4">
            <Field
              label="Responder en"
              name={`response-${priority}`}
              inputMode="decimal"
              maxLength={8}
              defaultValue={toHours(times[priority].responseMinutes)}
            />
            <Field
              label="Resolver en"
              name={`resolution-${priority}`}
              inputMode="decimal"
              maxLength={8}
              defaultValue={toHours(times[priority].resolutionMinutes)}
            />
          </div>
        </fieldset>
      ))}
    </>
  );
}
