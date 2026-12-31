import { sql } from "drizzle-orm";
import { expect, test } from "vitest";
import { withTenant } from "@/db/tenant";
import {
  createArea, createCategory, getArea, listAreas, listMyAreas, removeAreaMember, saveAreaMember, updateArea, updateCategory,
} from "@/modules/areas/service";
import { updateMember } from "@/modules/members/service";
import { addMember, makeOrg, owner } from "./helpers";

async function setup() {
  const org = await makeOrg();
  const admin = await addMember(org.id, "admin");
  const areas = await listAreas(org.id, admin.id);
  const find = (name: string) => areas.find((a) => a.name === name)!;
  return { org, admin, areas, it: find("IT Support"), hr: find("Recursos Humanos"), find };
}

test("una empresa nueva inicia con sus cuatro áreas y categorías", async () => {
  const { org, admin, areas, find } = await setup();
  expect(areas.map((a) => [a.name, a.isConfidential])).toEqual([
    ["Compras", false], ["IT Support", false], ["Mantenimiento", false], ["Recursos Humanos", true],
  ]);
  const purchases = await getArea(org.id, admin.id, find("Compras").id);
  expect(purchases!.categories).toHaveLength(3);
  expect(purchases!.categories.every((c) => c.requiresApproval)).toBe(true);
});

test("crear y editar áreas y categorías, sin nombres repetidos", async () => {
  const { org, admin } = await setup();
  const input = { name: "Legal", description: "", isConfidential: false };
  const id = await createArea(org.id, admin.id, input);
  await expect(createArea(org.id, admin.id, { ...input, name: "LEGAL" })).rejects.toThrow(/Ya existe/);
  await createCategory(org.id, admin.id, id, { name: "Contratos", requiresApproval: true });
  await expect(createCategory(org.id, admin.id, id, { name: "contratos", requiresApproval: false })).rejects.toThrow(/ya existe/);
  const { categories } = (await getArea(org.id, admin.id, id))!;
  await updateCategory(org.id, admin.id, categories[0].id, { name: "Convenios", requiresApproval: false, isActive: false });
  await updateArea(org.id, admin.id, id, { ...input, name: "Jurídico", isActive: false });
  expect(await getArea(org.id, admin.id, id)).toMatchObject({
    area: { name: "Jurídico", isActive: false },
    categories: [{ name: "Convenios", requiresApproval: false, isActive: false }],
  });
});

test.each(["requester", "agent"] as const)("un %s no configura áreas", async (role) => {
  const { org, it, admin } = await setup();
  const user = await addMember(org.id, role);
  const input = { name: "X1", description: "", isConfidential: false };
  await expect(createArea(org.id, user.id, input)).rejects.toThrow(/permiso/);
  await expect(updateArea(org.id, user.id, it.id, { ...input, isActive: true })).rejects.toThrow(/permiso/);
  await expect(createCategory(org.id, user.id, it.id, { name: "X1", requiresApproval: false })).rejects.toThrow(/permiso/);
  const category = (await getArea(org.id, admin.id, it.id))!.categories[0];
  await expect(updateCategory(org.id, user.id, category.id, { name: "X1", requiresApproval: false, isActive: true })).rejects.toThrow(/permiso/);
  await expect(saveAreaMember(org.id, user.id, it.id, user.id, true)).rejects.toThrow(/permiso/);
  expect(await listAreas(org.id, user.id)).toEqual([]);
  expect(await getArea(org.id, user.id, it.id)).toBeNull();
});

test("no se puede usar el área de otra empresa", async () => {
  const one = await setup();
  const two = await setup();
  expect(await getArea(one.org.id, one.admin.id, two.it.id)).toBeNull();
  await expect(createCategory(one.org.id, one.admin.id, two.it.id, { name: "Robo", requiresApproval: false })).rejects.toThrow(/No se encontró/);
  await expect(saveAreaMember(one.org.id, one.admin.id, two.it.id, one.admin.id, true)).rejects.toThrow(/permiso/);
  // Aun sin la validación del servicio, la llave compuesta lo impide.
  await expect(
    withTenant(one.org.id, one.admin.id, (tx) =>
      tx.execute(sql`insert into categories (organization_id, area_id, name) values (${one.org.id}, ${two.it.id}, 'Robo')`),
    ),
  ).rejects.toMatchObject({ cause: { code: "23503" } });
});

test("un área común la integra el administrador; un solicitante no puede atenderla", async () => {
  const { org, admin, it } = await setup();
  const agent = await addMember(org.id, "agent");
  const requester = await addMember(org.id, "requester");
  await saveAreaMember(org.id, admin.id, it.id, agent.id, true);
  expect(await listMyAreas(org.id, agent.id)).toMatchObject([{ name: "IT Support", isManager: true }]);
  expect(await listAreas(org.id, agent.id)).toHaveLength(1);
  await expect(saveAreaMember(org.id, admin.id, it.id, requester.id, false)).rejects.toThrow(/solicitante/);
  await removeAreaMember(org.id, admin.id, it.id, agent.id);
  expect(await listMyAreas(org.id, agent.id)).toEqual([]);
});

test("un administrador no puede entrar por su cuenta a un área confidencial con responsable", async () => {
  const { org, admin, hr } = await setup();
  const manager = await addMember(org.id, "agent");
  const agent = await addMember(org.id, "agent");
  await saveAreaMember(org.id, admin.id, hr.id, manager.id, true);

  await expect(saveAreaMember(org.id, admin.id, hr.id, admin.id, false)).rejects.toThrow(/permiso/);
  await expect(removeAreaMember(org.id, admin.id, hr.id, manager.id)).rejects.toThrow(/permiso/);
  await expect(
    updateArea(org.id, admin.id, hr.id, { name: "RH", description: "", isConfidential: false, isActive: true }),
  ).rejects.toThrow(/responsable/);

  // Lo mismo directo contra la base, sin pasar por el servicio.
  const direct = (query: ReturnType<typeof sql>) => withTenant(org.id, admin.id, (tx) => tx.execute(query));
  await expect(direct(sql`insert into area_members (organization_id, area_id, user_id) values (${org.id}, ${hr.id}, ${admin.id})`)).rejects.toMatchObject({ cause: { code: "42501" } });
  await expect(direct(sql`update areas set is_confidential = false where id = ${hr.id}`)).rejects.toMatchObject({ cause: { code: "42501" } });
  expect((await direct(sql`delete from area_members where area_id = ${hr.id}`)).rowCount).toBe(0);

  await saveAreaMember(org.id, manager.id, hr.id, agent.id, false);
  await expect(saveAreaMember(org.id, agent.id, hr.id, admin.id, false)).rejects.toThrow(/permiso/);
  await expect(removeAreaMember(org.id, manager.id, hr.id, manager.id)).rejects.toThrow(/conservar un responsable/);
  await expect(saveAreaMember(org.id, manager.id, hr.id, manager.id, false)).rejects.toThrow(/conservar un responsable/);
});

test("perder el acceso o pasar a solicitante saca a la persona de sus áreas", async () => {
  const { org, admin, it } = await setup();
  for (const change of [{ role: "requester" }, { status: "disabled" }] as const) {
    const agent = await addMember(org.id, "agent");
    await saveAreaMember(org.id, admin.id, it.id, agent.id, false);
    await updateMember(org.id, admin.id, agent.id, change);
    const { rows } = await owner.query("select 1 from area_members where user_id = $1", [agent.id]);
    expect(rows).toEqual([]);
  }
});
