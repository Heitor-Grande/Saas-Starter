export interface NavigationItem {
  id: string;
  href?: string;
  label: string;
  description: string;
  permissao?:
    | "VisualizarOrganização"
    | "VisualizarUsuarios"
    | "AdminPagamentos"
    | "VisualizaDashboardAdmin"
    | "VisualizaLogsAuditoria"
    | "VisualizaConfigGlobal"
    | "VisualizaPerfis"
    | "VisualizaPlanosAssinaturas"
    | "VisualizaPermissões"
    | "VisualizaOrganizaçãoUsuario";
  children?: NavigationItem[];
}

export const mainNavigation: NavigationItem[] = [
  {
    id: "general-dashboard",
    href: "/dashboard",
    label: "Dashboard Geral",
    description: "Indicadores"
  },
  {
    id: "my-organization",
    label: "Minha Organização",
    description: "Dados e membros da organização",
    children: [
      {
        id: "organizations",
        permissao: "VisualizarOrganização",
        href: "/organizacoes",
        label: "Organização",
        description: "Dados da minha organização"
      },
      {
        id: "users",
        permissao: "VisualizarUsuarios",
        href: "/usuarios",
        label: "Usuários",
        description: "Lista de todos os usuários da organização"
      },
      {
        id: "payments",
        permissao: "AdminPagamentos",
        href: "/pagamentos",
        label: "Pagamentos",
        description: "Mensalidades e formas de pagamento"
      }
    ]
  },
  {
    id: "system",
    label: "Sistema",
    description: "Operação e parâmetros",
    children: [
      {
        id: "general-admin-dashboard",
        permissao: "VisualizaDashboardAdmin",
        href: "/dashboardadmin",
        label: "Dashboard Admin",
        description: "Indicadores da aplicação"
      },
      {
        id: "audit-logs",
        permissao: "VisualizaLogsAuditoria",
        href: "/logs-auditoria",
        label: "Logs e Auditoria",
        description: "Histórico de atividades"
      },
      {
        id: "global-settings",
        permissao: "VisualizaConfigGlobal",
        href: "/configuracoes-globais",
        label: "Configurações Globais",
        description: "Parâmetros da aplicação"
      },
      {
        id: "plans-subscriptions",
        permissao: "VisualizaPlanosAssinaturas",
        href: "/planos-assinaturas",
        label: "Planos e Assinaturas",
        description: "Planos de assinatura do usuário"
      },
      {
        id: "profiles",
        permissao: "VisualizaPerfis",
        href: "/perfis-acesso",
        label: "Perfis",
        description: "Papéis administrativos"
      },
      {
        id: "permissions",
        permissao: "VisualizaPermissões",
        href: "/permissoes",
        label: "Permissões",
        description: "Permissões de acesso"
      },
      {
        id: "organizacoes-e-usuarios",
        permissao: "VisualizaOrganizaçãoUsuario",
        href: "/organizacoes-usuarios",
        label: "Organizações e Usuários",
        description: "Gerenciamento de organizações e usuários"
      },
    ]

  }
];
