import {
  Aperture,
  BarChart3,
  CalendarClock,
  Database,
  LayoutDashboard,
  Layers,
  ListChecks,
  MessagesSquare,
  Search,
  UserCog,
  Users,
  Webhook,
  Wrench,
  Zap,
} from 'lucide-react';

/** 侧边导航与快捷命令面板共用的页面清单（key 对应 common:nav.<key>） */
export const NAV_ITEMS = [
  { to: '/overview', key: 'overview', icon: LayoutDashboard },
  { to: '/chats', key: 'chats', icon: MessagesSquare },
  { to: '/accounts', key: 'accounts', icon: Users },
  { to: '/scheduled', key: 'scheduled', icon: CalendarClock },
  { to: '/stories', key: 'stories', icon: Aperture },
  { to: '/bulk', key: 'bulk', icon: ListChecks },
  { to: '/search', key: 'search', icon: Search },
  { to: '/events', key: 'events', icon: Zap },
  { to: '/archive', key: 'archive', icon: Database },
  { to: '/audit', key: 'audit', icon: BarChart3 },
  { to: '/webhook', key: 'webhook', icon: Webhook },
  { to: '/tools', key: 'tools', icon: Wrench },
  { to: '/extras', key: 'extras', icon: Layers },
  { to: '/settings', key: 'settings', icon: UserCog },
];
