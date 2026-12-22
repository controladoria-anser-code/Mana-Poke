import { useState } from 'react'
import { Pencil, Plus, Save } from 'lucide-react'
import { LOCKED_PERMS, PERM_GROUPS, PERM_LABEL, permissionSummary, type PermKey } from '../lib/perm'
import { plural } from '../lib/format'
import type { AccessProfile, ResponsibleOption, TeamUser } from '../types'
import { useWs } from './context'
import { CannotDeleteModal, ConfirmModal, Empty, Modal, PageHead, Switch } from './ui'

export function UsuariosView() {
  const ws = useWs()
  const users = [...ws.users].sort(
    (a, b) => Number(b.enabled) - Number(a.enabled) || a.display_name.localeCompare(b.display_name, 'pt-BR', { sensitivity: 'base' }),
  )
  const profiles = ws.accessProfiles
  const profileName = (id: string | null) => profiles.find((p) => p.id === id)?.name ?? '-'
  const team = [...ws.team].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'pt-BR'))

  async function toggle(profile: AccessProfile, perm: PermKey, on: boolean) {
    const next = on ? [...new Set([...profile.permissions, perm])] : profile.permissions.filter((p) => p !== perm)
    const result = await ws.rpc(
      'save_access_profile',
      { p_id: profile.id, p_name: profile.name, p_permissions: next, p_copy_from: null },
      `${profile.name}: ${on ? 'pode usar' : 'não vê mais'} ${PERM_LABEL[perm]}.`,
    )
    if (!result.ok) ws.toast(result.error ?? 'Erro.', 'err')
  }

  return (
    <>
      <PageHead
        eyebrow="Cadastros"
        title="Usuários"
        lead="Quem acessa o sistema e o que cada um pode fazer. Só administradores veem esta tela."
        right={
          <button className="btn pri" type="button" onClick={() => ws.openModal(<UserModal />)}>
            <Plus /> Novo usuário
          </button>
        }
      />
      <div className="tablewrap">
        <table style={{ minWidth: 720 }}>
          <thead>
            <tr>
              <th>Nome</th>
              <th>E-mail</th>
              <th>Perfil</th>
              <th>Situação</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className={u.enabled ? '' : 'off'}>
                <td className="t">
                  <b style={{ fontWeight: 600 }}>{u.display_name}</b> {u.id === ws.profile.id && <span className="pill p-info">Você</span>}
                </td>
                <td className="t">{u.email ?? '-'}</td>
                <td className="t">{profileName(u.access_profile_id)}</td>
                <td>
                  <span className={`pill ${u.enabled ? 'p-ok' : 'p-none'}`}>{u.enabled ? 'Ativo' : 'Inativo'}</span>
                </td>
                <td>
                  <div className="tact">
                    <button type="button" aria-label={`Editar ${u.display_name}`} onClick={() => ws.openModal(<UserModal user={u} />)}>
                      <Pencil />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="panel">
        <div className="sech">
          <div>
            <h2>Perfis de acesso</h2>
            <p>Marque o que cada perfil pode usar. A mudança vale na hora para todos os usuários do perfil.</p>
          </div>
          <button className="btn" type="button" onClick={() => ws.openModal(<ProfileModal />)}>
            <Plus /> Novo perfil
          </button>
        </div>
        <div className="tablewrap">
          <table style={{ minWidth: 300 + profiles.length * 130 }}>
            <thead>
              <tr>
                <th>Tela</th>
                {profiles.map((p) => {
                  const count = ws.users.filter((u) => u.access_profile_id === p.id && u.enabled).length
                  return (
                    <th key={p.id} className="num">
                      <div className="row" style={{ justifyContent: 'flex-end' }}>
                        <span>{p.name}</span>
                        {!p.is_admin && (
                          <button className="linkbtn" type="button" onClick={() => ws.openModal(<ProfileModal profile={p} />)}>
                            Editar
                          </button>
                        )}
                      </div>
                      <span className="hint" style={{ fontWeight: 400 }}>
                        {plural(count, 'usuário', 'usuários')}
                      </span>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {PERM_GROUPS.map(([group, items]) => (
                <GroupBlock key={group} title={group} span={profiles.length + 1}>
                  {items.map(([label, key]) => (
                    <tr key={key}>
                      <td className="t">{label}</td>
                      {profiles.map((p) => {
                        const on = p.is_admin || key === 'inicio' || p.permissions.includes(key)
                        const locked = p.is_admin || !!LOCKED_PERMS[key]
                        return (
                          <td key={p.id} className="num" style={{ paddingTop: 8, paddingBottom: 8 }}>
                            <Switch
                              checked={on}
                              disabled={locked}
                              title={p.is_admin ? 'O Administrador acessa tudo.' : LOCKED_PERMS[key] ?? `${p.name}: ${label}`}
                              onChange={(v) => void toggle(p, key, v)}
                            />
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </GroupBlock>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint" style={{ margin: 0 }}>
          “Ver custos, preços e metas” libera custo de insumos, valor em estoque, CMV e metas de rendimento. Sem ela, a pessoa opera mas
          não vê valores.
        </p>
      </section>

      <section className="panel">
        <div className="sech">
          <div>
            <h2>Equipe da cozinha</h2>
            <p>
              Quem produz no tablet. Não precisa de login: a pessoa toca no próprio nome ao iniciar uma produção. Nomes novos também podem
              ser adicionados na hora, pelo tablet.
            </p>
          </div>
          <button className="btn" type="button" onClick={() => ws.openModal(<TeamModal />)}>
            <Plus /> Adicionar pessoa
          </button>
        </div>
        {team.length ? (
          <div className="tablewrap">
            <table style={{ minWidth: 520 }}>
              <thead>
                <tr>
                  <th>Nome</th>
                  <th className="num">Produções</th>
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {team.map((t) => (
                  <tr key={t.id} className={t.active ? '' : 'off'}>
                    <td className="t">
                      <b style={{ fontWeight: 600 }}>{t.name}</b>
                    </td>
                    <td className="num">{ws.batches.filter((b) => !b.voided_at && b.responsible === t.name).length}</td>
                    <td>
                      <span className={`pill ${t.active ? 'p-ok' : 'p-none'}`}>{t.active ? 'Ativa' : 'Inativa'}</span>
                    </td>
                    <td>
                      <div className="tact">
                        <button type="button" aria-label={`Editar ${t.name}`} onClick={() => ws.openModal(<TeamModal member={t} />)}>
                          <Pencil />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>Ninguém cadastrado ainda.</Empty>
        )}
      </section>
    </>
  )
}

function GroupBlock({ title, span, children }: { title: string; span: number; children: React.ReactNode }) {
  return (
    <>
      <tr>
        <td colSpan={span} className="grp">
          {title}
        </td>
      </tr>
      {children}
    </>
  )
}

function UserModal({ user }: { user?: TeamUser }) {
  const ws = useWs()
  const [name, setName] = useState(user?.display_name ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [password, setPassword] = useState('')
  const defaultProfile = ws.accessProfiles.find((p) => p.system_role === 'operador') ?? ws.accessProfiles.find((p) => !p.is_admin)
  const [profileId, setProfileId] = useState(user?.access_profile_id ?? defaultProfile?.id ?? '')
  const [enabled, setEnabled] = useState(user?.enabled ?? true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const self = user?.id === ws.profile.id
  const adminIds = new Set(ws.accessProfiles.filter((p) => p.is_admin).map((p) => p.id))
  const activeAdmins = ws.users.filter((u) => u.enabled && u.access_profile_id && adminIds.has(u.access_profile_id))

  function askDelete() {
    if (!user) return
    const reasons: string[] = []
    if (self) reasons.push('é o seu próprio acesso')
    if (user.has_records) reasons.push('fez lançamentos: o nome precisa continuar no histórico')
    if (user.access_profile_id && adminIds.has(user.access_profile_id) && user.enabled && activeAdmins.length < 2)
      reasons.push('é o único administrador ativo')
    if (reasons.length) {
      ws.openModal(
        <CannotDeleteModal
          name={user.display_name}
          reasons={reasons}
          way={self ? 'Peça para outro administrador fazer isso.' : 'Para tirar o acesso, desligue “Acesso ativo” e salve.'}
          onBack={() => ws.openModal(<UserModal user={user} />)}
        />,
      )
      return
    }
    ws.openModal(
      <ConfirmModal
        title={`Excluir ${user.display_name}`}
        text="Essa pessoa nunca fez lançamentos, então o cadastro pode ser excluído de vez. Quem já lançou algo só pode ser desativado, para o nome continuar no histórico."
        button="Excluir usuário"
        onConfirm={async () => {
          const result = await ws.invoke('admin-delete-user', { userId: user.id }, `${user.display_name} excluído.`)
          if (!result.ok) return result.error
          ws.closeModal()
        }}
      />,
    )
  }

  async function save() {
    if (!ws.isAdmin) return setError('Só administradores cadastram usuários.')
    const cleanName = name.trim()
    const cleanEmail = email.trim().toLowerCase()
    if (!cleanName) return setError('Informe o nome.')
    if (!profileId) return setError('Escolha um perfil.')
    setBusy(true)
    if (!user) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setBusy(false)
        return setError('Informe um e-mail válido.')
      }
      if (password.length < 8) {
        setBusy(false)
        return setError('A senha precisa ter pelo menos 8 caracteres.')
      }
      const result = await ws.invoke(
        'admin-create-user',
        { email: cleanEmail, fullName: cleanName, password, accessProfileId: profileId },
        `${cleanName} cadastrado como ${ws.accessProfiles.find((p) => p.id === profileId)?.name}.`,
      )
      setBusy(false)
      if (!result.ok) return setError(result.error ?? 'Erro ao cadastrar.')
      ws.closeModal()
      return
    }
    if (self && !enabled) {
      setBusy(false)
      return setError('Você não pode desativar o próprio acesso.')
    }
    const losingAdmin =
      user.access_profile_id && adminIds.has(user.access_profile_id) && user.enabled && (!enabled || !adminIds.has(profileId))
    if (losingAdmin && activeAdmins.length < 2) {
      setBusy(false)
      return setError('O sistema precisa de pelo menos um administrador ativo.')
    }
    const steps: Array<[string, Record<string, unknown>]> = []
    if (cleanName !== user.display_name) steps.push(['set_user_name', { p_user_id: user.id, p_full_name: cleanName }])
    if (!self && profileId !== user.access_profile_id) steps.push(['set_user_access_profile', { p_user_id: user.id, p_profile_id: profileId }])
    if (!self && enabled !== user.enabled) steps.push(['set_user_enabled', { p_user_id: user.id, p_enabled: enabled }])
    for (const [fn, args] of steps) {
      const result = await ws.rpc(fn, args)
      if (!result.ok) {
        setBusy(false)
        return setError(result.error ?? 'Erro ao salvar.')
      }
    }
    setBusy(false)
    ws.toast(`${cleanName} atualizado.`)
    ws.closeModal()
  }

  return (
    <Modal
      title={user ? user.display_name : 'Novo usuário'}
      sub="Cadastros · usuário"
      footer={
        <>
          {user && (
            <button className="btn danger" type="button" style={{ marginRight: 'auto' }} onClick={askDelete}>
              Excluir usuário
            </button>
          )}
          <button className="btn" type="button" onClick={ws.closeModal}>
            Cancelar
          </button>
          <button className="btn pri" type="button" disabled={busy} onClick={() => void save()}>
            <Save /> {user ? 'Salvar' : 'Cadastrar'}
          </button>
        </>
      }
    >
      <div className="form">
        <div className="f full">
          <label htmlFor="un">Nome</label>
          <input id="un" value={name} placeholder="Ex.: Joana" onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="f full">
          <label htmlFor="ue">E-mail</label>
          <input id="ue" type="email" value={email} disabled={!!user} placeholder="nome@exemplo.com" onChange={(e) => setEmail(e.target.value)} />
        </div>
        {!user && (
          <div className="f full">
            <label htmlFor="upw">Senha inicial</label>
            <input id="upw" type="password" value={password} placeholder="Mínimo de 8 caracteres" onChange={(e) => setPassword(e.target.value)} />
          </div>
        )}
      </div>
      <div className="f">
        <span className="flabel">Perfil</span>
        <div className="opts">
          {ws.accessProfiles.map((p) => (
            <label key={p.id} className="opt">
              <input type="radio" name="uperf" value={p.id} checked={profileId === p.id} disabled={self} onChange={() => setProfileId(p.id)} />
              <span>
                <b>{p.name}</b>
                <small>{permissionSummary(p.is_admin, p.permissions)}</small>
              </span>
            </label>
          ))}
        </div>
        {self && <span className="hint">Você não pode mudar o próprio perfil.</span>}
      </div>
      {user ? (
        <div className="f">
          <Switch checked={enabled} onChange={setEnabled} disabled={self} label="Acesso ativo" />
          <span className="hint">Inativo não entra no sistema. O nome continua no histórico de lançamentos.</span>
        </div>
      ) : (
        <p className="hint" style={{ margin: 0 }}>
          Passe o e-mail e a senha inicial para a pessoa. Ela pode trocar a senha depois.
        </p>
      )}
      {error && <div className="hint err">{error}</div>}
    </Modal>
  )
}

function ProfileModal({ profile }: { profile?: AccessProfile }) {
  const ws = useWs()
  const [name, setName] = useState(profile?.name ?? '')
  const [copyFrom, setCopyFrom] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const users = profile ? ws.users.filter((u) => u.access_profile_id === profile.id) : []

  async function save() {
    if (!name.trim()) return setError('Dê um nome ao perfil.')
    setBusy(true)
    const result = await ws.rpc(
      'save_access_profile',
      { p_id: profile?.id ?? null, p_name: name.trim(), p_permissions: profile ? profile.permissions : null, p_copy_from: copyFrom || null },
      profile ? `Perfil ${name.trim()} atualizado.` : `Perfil ${name.trim()} criado.`,
    )
    setBusy(false)
    if (!result.ok) return setError(result.error ?? 'Erro.')
    ws.closeModal()
  }

  function askDelete() {
    if (!profile) return
    if (users.length) {
      ws.openModal(
        <CannotDeleteModal
          name={profile.name}
          reasons={[`usado por ${plural(users.length, 'usuário', 'usuários')}: ${users.map((u) => u.display_name).join(', ')}`]}
          way="Mude o perfil dessas pessoas antes (Cadastros › Usuários)."
          onBack={() => ws.openModal(<ProfileModal profile={profile} />)}
        />,
      )
      return
    }
    ws.openModal(
      <ConfirmModal
        title={`Excluir perfil ${profile.name}`}
        text="Nenhum usuário usa este perfil. Não dá para desfazer."
        button="Excluir perfil"
        onConfirm={async () => {
          const result = await ws.rpc('delete_access_profile', { p_id: profile.id }, `Perfil ${profile.name} excluído.`)
          if (!result.ok) return result.error
          ws.closeModal()
        }}
      />,
    )
  }

  return (
    <Modal
      title={profile ? profile.name : 'Novo perfil'}
      sub="Cadastros · perfil de acesso"
      footer={
        <>
          {profile && (
            <button className="btn danger" type="button" style={{ marginRight: 'auto' }} onClick={askDelete}>
              Excluir perfil
            </button>
          )}
          <button className="btn" type="button" onClick={ws.closeModal}>
            Cancelar
          </button>
          <button className="btn pri" type="button" disabled={busy} onClick={() => void save()}>
            <Save /> {profile ? 'Salvar' : 'Criar perfil'}
          </button>
        </>
      }
    >
      <div className="form">
        <div className="f full">
          <label htmlFor="pfn">Nome do perfil</label>
          <input id="pfn" value={name} placeholder="Ex.: Gerente" onChange={(e) => setName(e.target.value)} />
        </div>
        {!profile && (
          <div className="f full">
            <label htmlFor="pfc">Começar com as permissões de</label>
            <select id="pfc" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
              <option value="">Nenhuma tela</option>
              {ws.accessProfiles
                .filter((p) => !p.is_admin)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </div>
        )}
      </div>
      <p className="hint" style={{ margin: 0 }}>
        {profile
          ? users.length
            ? `Usado por ${plural(users.length, 'usuário', 'usuários')}. Para excluir, mude antes o perfil dessas pessoas.`
            : 'Nenhum usuário usa este perfil.'
          : 'Depois de criar, marque as telas na tabela de perfis.'}
      </p>
      {error && <div className="hint err">{error}</div>}
    </Modal>
  )
}

function TeamModal({ member }: { member?: ResponsibleOption }) {
  const ws = useWs()
  const [name, setName] = useState(member?.name ?? '')
  const [active, setActive] = useState(member?.active ?? true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lots = member ? ws.batches.filter((b) => b.responsible === member.name).length : 0

  async function save() {
    if (!name.trim()) return setError('Informe o nome.')
    setBusy(true)
    const result = await ws.rpc('save_team_member', { p_id: member?.id ?? null, p_name: name, p_active: active }, 'Equipe atualizada.')
    setBusy(false)
    if (!result.ok) return setError(result.error ?? 'Erro.')
    ws.closeModal()
  }

  function askDelete() {
    if (!member) return
    if (lots) {
      ws.openModal(
        <CannotDeleteModal
          name={member.name}
          reasons={[`tem ${plural(lots, 'produção registrada', 'produções registradas')}: o nome precisa continuar no histórico`]}
          way="Para tirar do tablet, desligue “Aparece no tablet”."
          onBack={() => ws.openModal(<TeamModal member={member} />)}
        />,
      )
      return
    }
    ws.openModal(
      <ConfirmModal
        title={`Excluir ${member.name}`}
        text="Some da lista do tablet. Não dá para desfazer."
        button="Excluir"
        onConfirm={async () => {
          const result = await ws.rpc('delete_team_member', { p_id: member.id }, `${member.name} excluído.`)
          if (!result.ok) return result.error
          ws.closeModal()
        }}
      />,
    )
  }

  return (
    <Modal
      title={member ? member.name : 'Adicionar pessoa'}
      sub="Equipe da cozinha"
      footer={
        <>
          {member && (
            <button className="btn danger" type="button" style={{ marginRight: 'auto' }} onClick={askDelete}>
              Excluir
            </button>
          )}
          <button className="btn" type="button" onClick={ws.closeModal}>
            Cancelar
          </button>
          <button className="btn pri" type="button" disabled={busy} onClick={() => void save()}>
            <Save /> Salvar
          </button>
        </>
      }
    >
      <div className="f">
        <label htmlFor="eqn">Nome</label>
        <input id="eqn" value={name} placeholder="Como aparece no tablet" onChange={(e) => setName(e.target.value)} />
      </div>
      {member && (
        <div className="f">
          <Switch checked={active} onChange={setActive} label="Aparece no tablet" />
        </div>
      )}
      {lots > 0 && (
        <p className="hint" style={{ margin: 0 }}>
          Mudar o nome atualiza também as produções que ela já fez.
        </p>
      )}
      {error && <div className="hint err">{error}</div>}
    </Modal>
  )
}
