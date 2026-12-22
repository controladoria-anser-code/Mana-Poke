// Permissões por tela. A chave é a mesma usada no banco (access_profiles.permissions)
// e nas funções `current_user_can(...)`.

export type ViewKey =
  | 'inicio'
  | 'dashboard'
  | 'insumos'
  | 'subprodutos'
  | 'locais'
  | 'fichas'
  | 'usuarios'
  | 'estoque'
  | 'producao'
  | 'auditoria'
  | 'r-rend'
  | 'r-mov'
  | 'r-custos'
  | 'r-alertas'
  | 'perfil'

export type PermKey = Exclude<ViewKey, 'perfil' | 'dashboard'> | 'recebimento' | 'saida' | 'transferencia' | 'custos'

export const PERM_GROUPS: Array<[string, Array<[string, PermKey]>]> = [
  ['Início', [['Início', 'inicio']]],
  [
    'Cadastros',
    [
      ['Insumos', 'insumos'],
      ['Subprodutos', 'subprodutos'],
      ['Estoques', 'locais'],
      ['Fichas técnicas', 'fichas'],
      ['Usuários', 'usuarios'],
    ],
  ],
  [
    'Operação',
    [
      ['Estoque', 'estoque'],
      ['Produção', 'producao'],
      ['Auditoria', 'auditoria'],
    ],
  ],
  [
    'Lançamentos na tela Estoque',
    [
      ['Entradas', 'recebimento'],
      ['Saídas', 'saida'],
      ['Transferências', 'transferencia'],
    ],
  ],
  [
    'Relatórios',
    [
      ['Rendimento', 'r-rend'],
      ['Movimentações', 'r-mov'],
      ['Custos', 'r-custos'],
      ['Alertas', 'r-alertas'],
    ],
  ],
  ['Dados', [['Ver custos, preços e metas', 'custos']]],
]

export const LOCKED_PERMS: Partial<Record<PermKey, string>> = {
  inicio: 'Todos os perfis veem o Início.',
  usuarios: 'Só o perfil Administrador gerencia usuários.',
}

export const PERM_LABEL: Record<string, string> = Object.fromEntries(
  PERM_GROUPS.flatMap(([, items]) => items.map(([label, key]) => [key, label])),
)

export function permissionSummary(isAdmin: boolean, permissions: string[]) {
  if (isAdmin) return 'Tudo, inclusive usuários e perfis.'
  const names = PERM_GROUPS.flatMap(([, items]) => items)
    .filter(([, key]) => key !== 'inicio' && permissions.includes(key))
    .map(([label]) => label)
  return names.length ? `${names.join(', ')}.` : 'Só o Início.'
}
