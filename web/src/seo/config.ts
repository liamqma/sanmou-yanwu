export const SITE = {
  name: '演武参谋',
  alternateName: '三国谋定天下演武参谋',
  origin: 'https://sanmouyanwu.com',
  image: '/logo512.png',
  language: 'zh-CN',
  locale: 'zh_CN',
} as const;

export interface SeoRoute {
  path: string;
  title: string;
  description: string;
  heading: string;
  navLabel: string;
  index: boolean;
}

export const SEO_ROUTES: readonly SeoRoute[] = [
  {
    path: '/',
    title: '三国谋定天下演武配将与战法推荐｜演武参谋',
    description:
      '三国谋定天下演武配将工具，基于历史战报数据推荐武将与战法，并提供三队编排、赛季筛选和选择分析。',
    heading: '演武配将与战法推荐',
    navLabel: '对局推荐',
    index: true,
  },
  {
    path: '/simulate',
    title: '三国谋定天下演武模拟对战｜演武参谋',
    description:
      '三国谋定天下演武模拟对战，在浏览器里让两支队伍对打几百场，看胜率、每名武将的伤害和治疗，以及一场战报。',
    heading: '模拟对战',
    navLabel: '模拟对战',
    index: true,
  },
  {
    path: '/analytics',
    title: '三国谋定天下演武数据与武将战法排行｜演武参谋',
    description:
      '查看三国谋定天下演武中游戏最常提供、玩家最常选择的武将与战法。',
    heading: '数据洞察',
    navLabel: '数据洞察',
    index: true,
  },
  {
    path: '/contributors',
    title: '三国谋定天下演武战报贡献榜｜演武参谋',
    description:
      '查看三国谋定天下演武社区战报贡献榜，了解帮助完善武将、战法与阵容推荐数据的贡献者。',
    heading: '战报贡献榜',
    navLabel: '战报贡献榜',
    index: true,
  },
] as const;

export const NOT_FOUND_SEO: SeoRoute = {
  path: '/404',
  title: '页面未找到｜演武参谋',
  description: '没有找到你访问的演武参谋页面。',
  heading: '页面未找到',
  navLabel: '页面未找到',
  index: false,
};

export const normalizePath = (path: string) => {
  const normalized = path.replace(/\/+$/, '');
  return normalized || '/';
};

export const findSeoRoute = (path: string) =>
  SEO_ROUTES.find((route) => route.path === normalizePath(path)) ?? NOT_FOUND_SEO;

export const canonicalUrl = (route: SeoRoute) =>
  `${SITE.origin}${route.path === '/' ? '/' : route.path}`;

export const socialImageUrl = () => `${SITE.origin}${SITE.image}`;

export const buildStructuredData = (route: SeoRoute) => {
  const url = canonicalUrl(route);
  const website = {
    '@type': 'WebSite',
    '@id': `${SITE.origin}/#website`,
    url: `${SITE.origin}/`,
    name: SITE.name,
    alternateName: SITE.alternateName,
    inLanguage: SITE.language,
  };
  const webpage = {
    '@type': 'WebPage',
    '@id': `${url}#webpage`,
    url,
    name: route.title,
    description: route.description,
    inLanguage: SITE.language,
    isPartOf: { '@id': website['@id'] },
  };

  const graph: Record<string, unknown>[] = [website, webpage];
  if (route.path !== '/') {
    graph.push({
      '@type': 'BreadcrumbList',
      '@id': `${url}#breadcrumb`,
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: SITE.name,
          item: `${SITE.origin}/`,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: route.navLabel,
          item: url,
        },
      ],
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
};
