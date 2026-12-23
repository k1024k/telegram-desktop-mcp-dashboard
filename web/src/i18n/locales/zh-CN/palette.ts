const palette = {
  placeholder: '搜索页面、会话、工具或操作…',
  title: '快捷搜索',
  groups: { page: '页面', action: '操作', chat: '会话', tool: '工具' },
  empty: '没有匹配结果',
  emptyHint: '换个关键词试试，或输入会话标题、工具名',
  hint: '↑↓ 选择 · Enter 打开 · Esc 关闭',
  loading: '正在加载会话与工具…',
  chatsFailed: '加载会话失败：{{error}}',
  toolsFailed: '加载工具目录失败：{{error}}',
  actions: {
    toggleTheme: '切换深色 / 浅色主题',
    refresh: '刷新当前页面',
    settings: '打开连接设置',
    language: '切换界面语言（中 / 英）',
  },
};

export default palette;
