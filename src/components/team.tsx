"use client";

import { useState } from "react";
import { KeyRound, Plus, Trash2, UserPlus } from "lucide-react";
import { ActionButton, Field, Modal, Spinner, useAction, useConfirm } from "./client";
import { Select } from "./select";
import { Badge } from "./ui";
import { createUser, deleteRole, deleteUser, saveRole, setUserPassword, updateUser } from "@/lib/actions/team";

interface RoleItem { key: string; name: string; base: "super_admin" | "manager" | "developer"; permissions: string[]; builtIn: boolean }
interface Member { id: string; email: string; name: string; role: string; active: boolean }
interface Perm { key: string; label: string }

const BASE_LABEL = {
  super_admin: "Everything, all leads",
  manager: "Own leads and the unassigned pool",
  developer: "Masked data only",
} as const;

export function TeamAdmin({ members, roles, permissions, selfId }: { members: Member[]; roles: RoleItem[]; permissions: Perm[]; selfId: string }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<RoleItem | "new" | null>(null);
  const [reset, setReset] = useState<Member | null>(null);
  const { run, pending } = useAction();

  return (
    <div className="space-y-4">
      <section className="glass p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">People ({members.length})</h2>
          <button className="btn-gold" onClick={() => setAdding(true)}><UserPlus size={14} /> Create user</button>
        </div>
        <ul className="divide-y divide-brand-100 text-sm">
          {members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1">
                <b>{m.name}</b> {m.id === selfId && <Badge tone="brand">You</Badge>}
                <span className="block truncate text-xs text-muted">{m.email}</span>
              </span>
              <Select className="input !w-48" value={m.role} disabled={m.id === selfId || pending} onChange={(e) => run(() => updateUser(m.id, { role: e.target.value }))} aria-label={`Role of ${m.name}`}>
                {roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
                {!roles.some((r) => r.key === m.role) && <option value={m.role}>{m.role} (missing)</option>}
              </Select>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={m.active} disabled={m.id === selfId || pending} onChange={(e) => run(() => updateUser(m.id, { active: e.target.checked }))} /> Active</label>
              <button className="btn-ghost btn-sm" onClick={() => setReset(m)}><KeyRound size={13} /> Password</button>
              {m.id !== selfId && <ActionButton className="btn btn-sm text-red-600" confirm={`Delete ${m.email}? They will no longer be able to sign in.`} action={() => deleteUser(m.id)}><Trash2 size={13} /></ActionButton>}
            </li>
          ))}
        </ul>
      </section>

      <section className="glass p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Roles</h2>
            <p className="text-sm text-muted">Super admin, Manager and Developer are built in. Create your own, such as &ldquo;Sales rep&rdquo; or &ldquo;Reviewer&rdquo;, and choose exactly what it can do.</p>
          </div>
          <button className="btn-ghost" onClick={() => setEditing("new")}><Plus size={14} /> New role</button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-2 pr-3 font-semibold">Permission</th>
                {roles.map((r) => (
                  <th key={r.key} className="px-2 py-2 text-center font-semibold">
                    {r.builtIn ? r.name : <button className="underline decoration-dotted" onClick={() => setEditing(r)}>{r.name}</button>}
                    <span className="block text-[10px] font-normal">{members.filter((m) => m.role === r.key).length} people</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {permissions.map((p) => (
                <tr key={p.key} className="border-t border-brand-100/70">
                  <td className="py-1.5 pr-3">{p.label}</td>
                  {roles.map((r) => <td key={r.key} className="px-2 text-center">{r.permissions.includes(p.key) ? <span className="font-bold text-emerald-700">✓</span> : <span className="text-slate-300">–</span>}</td>)}
                </tr>
              ))}
              <tr className="border-t border-brand-100/70">
                <td className="py-1.5 pr-3">Lead data visible</td>
                {roles.map((r) => <td key={r.key} className="px-2 text-center text-[11px] text-muted">{BASE_LABEL[r.base]}</td>)}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted">Built-in roles are fixed. The permission &ldquo;Approve and send replies&rdquo; also lets managers send when &ldquo;Managers can approve&rdquo; is on in Settings.</p>
      </section>

      {adding && <CreateUser roles={roles} onClose={() => setAdding(false)} />}
      {editing && <RoleEditor role={editing === "new" ? null : editing} permissions={permissions} onClose={() => setEditing(null)} />}
      {reset && <ResetPassword member={reset} onClose={() => setReset(null)} />}
    </div>
  );
}

function CreateUser({ roles, onClose }: { roles: RoleItem[]; onClose: () => void }) {
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "manager" });
  const { run, pending } = useAction();
  return (
    <Modal title="Create user" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => createUser(form), onClose); }}>
        <Field label="Full name"><input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Email (their login)"><input className="input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label="Password" hint="At least 10 characters. Share it privately. They can change it from the reset link on the sign-in page.">
          <input className="input" type="text" required minLength={10} autoComplete="off" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        <Field label="Role">
          <Select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>{roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</Select>
        </Field>
        <button className="btn-primary" disabled={pending}>{pending && <Spinner />} Create user</button>
      </form>
    </Modal>
  );
}

function ResetPassword({ member, onClose }: { member: Member; onClose: () => void }) {
  const [password, setPassword] = useState("");
  const { run, pending } = useAction();
  return (
    <Modal title={`New password for ${member.name}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => setUserPassword(member.id, password), onClose); }}>
        <Field label="New password" hint="At least 10 characters."><input className="input" type="text" required minLength={10} autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <button className="btn-primary" disabled={pending}>{pending && <Spinner />} Change password</button>
      </form>
    </Modal>
  );
}

function RoleEditor({ role, permissions, onClose }: { role: RoleItem | null; permissions: Perm[]; onClose: () => void }) {
  const [name, setName] = useState(role?.name ?? "");
  const [base, setBase] = useState<RoleItem["base"]>(role?.base ?? "manager");
  const [picked, setPicked] = useState<string[]>(role?.permissions ?? ["leads.edit", "replies.draft"]);
  const { run, pending } = useAction();
  const ask = useConfirm();
  const toggle = (k: string) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  return (
    <Modal title={role ? `Edit ${role.name}` : "New role"} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => saveRole({ key: role?.key, name, base, permissions: picked }), onClose); }}>
        <Field label="Role name"><input className="input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Sales rep" /></Field>
        <Field label="Which leads can they see?">
          <Select className="input" value={base} onChange={(e) => setBase(e.target.value as RoleItem["base"])}>
            <option value="super_admin">All leads, nothing hidden</option>
            <option value="manager">Their own leads and the unassigned pool</option>
            <option value="developer">Masked data only (no contact details)</option>
          </Select>
        </Field>
        <fieldset className="space-y-1.5 text-sm">
          <legend className="mb-1 text-xs font-semibold text-muted">What can they do?</legend>
          {permissions.map((p) => <label key={p.key} className="flex items-start gap-2"><input className="mt-1" type="checkbox" checked={picked.includes(p.key)} onChange={() => toggle(p.key)} />{p.label}</label>)}
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={pending}>{pending && <Spinner />} Save role</button>
          {role && <button type="button" className="btn text-red-600" disabled={pending} onClick={async () => (await ask(`Delete the role ${role.name}?`)) && run(() => deleteRole(role.key), onClose)}>Delete role</button>}
        </div>
      </form>
    </Modal>
  );
}
