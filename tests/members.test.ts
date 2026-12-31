import { expect, test } from "vitest";
import { inviteMember, listMyOrganizations, listPeople, revokeInvitation, updateMember } from "@/modules/members/service";
import { acceptInvitation, previewInvitation } from "@/modules/invitations/service";
import { createClient, inviteClientAdmin, isPlatformAdmin, listClients, setClientStatus } from "@/modules/platform/service";
import { addMember, makeOrg, makeUser, owner, tokenOf } from "./helpers";

test("alta de cliente: el super admin invita y el administrador entra", async () => {
  const root = await makeUser({ platformAdmin: true });
  const admin = await makeUser();
  const slug = `alta-${root.id.slice(0, 8)}`;
  const token = tokenOf(await createClient(root.id, { name: "Alta", slug, adminEmail: admin.email }));

  expect(await previewInvitation(token)).toEqual({
    organizationName: "Alta", email: admin.email, role: "admin", accountExists: true,
  });
  expect(await acceptInvitation(token, admin.id)).toBe(slug);
  expect(await listMyOrganizations(admin.id)).toMatchObject([{ slug, role: "admin" }]);
  await expect(acceptInvitation(token, admin.id)).rejects.toThrow(/ya no es válida/);
  await expect(createClient(root.id, { name: "Otra", slug, adminEmail: admin.email })).rejects.toThrow(/en uso/);
});

test("solo el super admin usa las funciones de plataforma", async () => {
  const org = await makeOrg();
  const admin = await addMember(org.id, "admin");
  expect(await isPlatformAdmin(admin.id)).toBe(false);
  await expect(listClients(admin.id)).rejects.toThrow(/permiso/);
  await expect(createClient(admin.id, { name: "X", slug: "no-permitida", adminEmail: "x@x.test" })).rejects.toThrow(/permiso/);
  await expect(setClientStatus(admin.id, org.id, "suspended")).rejects.toThrow(/permiso/);
  await expect(inviteClientAdmin(admin.id, org.id, "x@x.test")).rejects.toThrow(/permiso/);
});

test.each(["requester", "agent"] as const)("un %s no administra personas", async (role) => {
  const org = await makeOrg();
  const admin = await addMember(org.id, "admin");
  const user = await addMember(org.id, role);
  await expect(listPeople(org.id, user.id)).rejects.toThrow(/permiso/);
  await expect(inviteMember(org.id, user.id, { email: "x@x.test", role: "admin" })).rejects.toThrow(/permiso/);
  await expect(updateMember(org.id, user.id, user.id, { role: "admin" })).rejects.toThrow(/permiso/);
  await expect(updateMember(org.id, user.id, admin.id, { status: "disabled" })).rejects.toThrow(/permiso/);
});

test("una invitación no sirve con otro correo, vencida, cancelada o reemplazada", async () => {
  const org = await makeOrg();
  const admin = await addMember(org.id, "admin");
  const guest = await makeUser();
  const stranger = await makeUser();
  const invite = async () => tokenOf(await inviteMember(org.id, admin.id, { email: guest.email, role: "agent" }));

  const first = await invite();
  await expect(acceptInvitation(first, stranger.id)).rejects.toThrow(/otro correo/);

  const second = await invite();
  expect(await previewInvitation(first)).toBeNull();

  const { pending } = await listPeople(org.id, admin.id);
  await revokeInvitation(org.id, admin.id, pending[0].id);
  await expect(acceptInvitation(second, guest.id)).rejects.toThrow();

  const third = await invite();
  await owner.query("update invitations set expires_at = now() where organization_id = $1", [org.id]);
  expect(await previewInvitation(third)).toBeNull();
  await expect(acceptInvitation(third, guest.id)).rejects.toThrow();
  expect(await listMyOrganizations(guest.id)).toEqual([]);
});

test("el enlace no se guarda en la base", async () => {
  const org = await makeOrg();
  const admin = await addMember(org.id, "admin");
  const token = tokenOf(await inviteMember(org.id, admin.id, { email: "a@a.test", role: "agent" }));
  const { rows } = await owner.query("select * from invitations where organization_id = $1", [org.id]);
  expect(JSON.stringify(rows)).not.toContain(token);
});

test("quitar el acceso surte efecto, y una nueva invitación lo devuelve", async () => {
  const org = await makeOrg();
  const admin = await addMember(org.id, "admin");
  const agent = await addMember(org.id, "agent");
  await expect(inviteMember(org.id, admin.id, { email: agent.email, role: "agent" })).rejects.toThrow(/ya pertenece/);
  await updateMember(org.id, admin.id, agent.id, { status: "disabled" });
  expect(await listMyOrganizations(agent.id)).toEqual([]);
  const token = tokenOf(await inviteMember(org.id, admin.id, { email: agent.email, role: "requester" }));
  await acceptInvitation(token, agent.id);
  expect(await listMyOrganizations(agent.id)).toMatchObject([{ role: "requester" }]);
});

test("dos administradores que se quitan el rol a la vez no dejan la empresa sin administrador", async () => {
  for (let i = 0; i < 5; i++) {
    const org = await makeOrg();
    const [x, y] = [await addMember(org.id, "admin"), await addMember(org.id, "admin")];
    const results = await Promise.allSettled([
      updateMember(org.id, x.id, y.id, { role: "requester" }),
      updateMember(org.id, y.id, x.id, { role: "requester" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  }
  const org = await makeOrg();
  const only = await addMember(org.id, "admin");
  await expect(updateMember(org.id, only.id, only.id, { role: "agent" })).rejects.toThrow(/al menos un administrador/);
});

test("suspender una empresa bloquea a sus miembros e invitaciones", async () => {
  const root = await makeUser({ platformAdmin: true });
  const org = await makeOrg();
  const admin = await addMember(org.id, "admin");
  const token = tokenOf(await inviteMember(org.id, admin.id, { email: "b@b.test", role: "agent" }));
  await setClientStatus(root.id, org.id, "suspended");
  await expect(listPeople(org.id, admin.id)).rejects.toThrow(/acceso/);
  expect(await previewInvitation(token)).toBeNull();
  await setClientStatus(root.id, org.id, "active");
  expect((await listPeople(org.id, admin.id)).members).toHaveLength(1);
});

test("el super admin recibe un aviso claro si el correo ya tiene invitación con otro rol", async () => {
  const root = await makeUser({ platformAdmin: true });
  const org = await makeOrg();
  const admin = await addMember(org.id, "admin");
  await inviteMember(org.id, admin.id, { email: "c@c.test", role: "agent" });
  await expect(inviteClientAdmin(root.id, org.id, "c@c.test")).rejects.toThrow(/otro rol/);
});
