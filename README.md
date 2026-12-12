# 观物 · 韩国美物内容运营工作台

面向韩国非化妆品美物、配饰与美妆工具的公开观测报告。按眼镜、珠宝、包袋和美妆工具选取八个韩国品牌，实际平台覆盖见数据页及 `data/brands.json`。地区代表观察市场，播放量是频道公开的全球累计。发布日期和采集时间分别保存，历史不回填。

## 使用

- **观测总览**切换 7 / 30 天或选定历史观测时间。图表按发布日期统计当前样本，每日数值可展开查看。来源失败时保留最近成功的数据并显示记录。
- **搜索与内容热词**展示 Naver DataLab 时尚配饰购物日榜、W Concept 站内热搜前十、ZIGZAG 官方搜索周报披露的涨跌词、BrunchStory 文章的共现标签，以及 Daum 综合议题趋势。五个来源各自保留统计单位、采集时间和原始链接。品牌帖子另外按关键词命中数比较，支持品牌覆盖矩阵和平台话题计数。
- **内容监测**支持关键词、平台、发布时间和播放增速排序。选入选题篮时保留该次观测，可填写开头手法和改编方向，再导出 Markdown 简报。
- **广告监控**每日按韩国投放地区和广告主主页 ID 保存实际返回的创意，并保留既有的人工核查。可按主页打开韩国广告库，记录精确计数或平台约数，也接受经过核查的广告主主页、地区、素材和计数快照。按相同来源和地区比较两个时间点，区分首次发现、连续出现、本次未见和确认停投。
- **KOL 追踪**在当前标签页解析 CSV / XLSX，确认字段映射并选择工作表。对同币种、同观察窗口的已结案合作计算加权互动分与新报价。原表和排名仅保存在该标签页的 sessionStorage。
- **数据与配置**支持个人快照批量导入、数据导出、工作区切换和品牌配置。个人数据存储在本浏览器，跨设备可通过快照导出、导入。各模块可复制填好配置与观测依据的原始提示词。

## 运行与验收

使用 Node 24、Python 3.9 以上。生产页面使用静态 HTML、CSS、原生 ES 模块。Playwright 用于读取 W Concept 公开搜索框和浏览器验收。

```sh
npm ci
npm test
npm run build
python3 -m http.server 48751 --bind 127.0.0.1 --directory dist
```

另开终端执行 `npx playwright install chromium` 与 `npm run test:ui`。已有 Chrome 时可将 `CHROME_BINARY` 指向可执行文件。测试涵盖六个页面、桌面/手机/平板布局、无 JavaScript 阅读、快照导入冲突、日期对比、选题导出、多工作表导入、报价复算和错误处理。界面截图写入 `output/playwright/`。测试用数据与公开观测完全分开。

## 每日更新与发布

工作流在主分支推送、手动运行及计划的每日韩国时间 08:17 触发。GitHub 的定时事件可能延迟，看板显示各来源最近采集时间。当天 09:17 后仍无当天观测，或超过 26 小时未采集时会提示。手动更新 YouTube 可运行 `python3 scripts/refresh.py`，再重新构建。脚本按频道校验和保存真实视频，未公开指标存为 null。Git 仓库保留公开快照。个人导入与报价表不进入发布目录。

在仓库 Settings → Pages 将 Source 设置为 GitHub Actions。工作流先采集、校验、构建并运行浏览器验收，再保存观测并发布 dist。来源健康检查是独立任务，来源失败时会报告对应类别，看板显示各来源失败原因和上次成功时间。YouTube 频道独立处理，失败的频道保留历史时间，成功的频道保存本轮结果。临时超时、429 和 5xx 最多尝试三次，遵守较长的 Retry-After；403 和内容校验错误直接报告。
Instagram 和已核实的 TikTok 官号优先从平台公开展示的主页内容采样，无需第三方密钥。公开页不可读时可用已配置的 ScrapeCreators 额度补采；韩国 Meta 广告和 J.ESTINA 的 TikTok 品牌提及仍使用该服务。可在仓库 Actions Variables 把 `SOCIAL_MODE` 设为 `free`，关闭所有 ScrapeCreators 请求。密钥保存在 Actions Secret `SCRAPECREATORS_API_KEY`。同一韩国自然日重跑只补未成功的项目。提交说明中的 `[observe]` 触发补采，`[public-social]` 仅验收免费主页，`[search]` 单独更新韩国关键词。数据页展示实际来源、采样方式、条数和最近成功时间。

- Instagram 校验主页和原帖作者，跳过其他账号主发的合著及隐藏的互动指标。TikTok 校验账号名和已核实的数字 ID，取公开主页展示的前十条视频。嵌入页缺少发布时间时，按同品牌原帖链接匹配已核实的历史发布日期。启用第三方补采时，出现新的待核视频才查询该账号的首批原帖。仍缺日期的视频在内容页单列，可打开原帖。韩国是观察和检索市场，互动数为原帖公开累计。
- J.ESTINA 的 TikTok 官号尚待确认时，每周重新核对韩国官网和官方 Instagram 明确链接的主页，每日用韩国代理检索含「제이에스티나」的公开视频。结果保留实际作者，在内容页的「TikTok 品牌提及」中单列。原帖无法核实时记录字段类型和数量，保留上次成功观测。
- Meta 广告用 `country=KR`、`status=ACTIVE` 和已核实的主页 ID 取首批创意。主页查询暂时失败时，可用同地区搜索结果按主页 ID 复核。每条记录保留广告库 ID 和直达链接。采样条数与广告主在投总量是两个字段，平台未提供总量时显示「—」。
- 任一来源异常时保留历史与最近成功时间。ScrapeCreators 返回 HTTP 402 后，本轮停止向该服务发请求，后续品牌继续检查免费来源。工作流没有购买额度的操作。

[数据服务接口文档](https://docs.scrapecreators.com/introduction/) · [仓库密钥设置](https://github.com/KamisamaJin/rex-operation-dashboard/settings/secrets/actions)


## 快照格式

JSON 可包含一份快照或快照数组。每份必须有 version（1）、带时区的 observed_at、source、region 和 posts、topics、ads 数组。可选 ad_checks 独立保存广告主在投总量。参考 data/public 中的真实文件，或从数据页下载模板。数值接受非负整数与 null；0 表示已经核实为零。通过来源、地区、观测时间去重，同键异值会拒绝整个导入批次。

| 数组 | 记录字段 |
| --- | --- |
| posts | id、platform、account、url、published_at、text、keywords，以及 views、likes、comments、saves、shares；可附 thumbnail |
| topics | keyword、platform、count、url |
| ads | id、page_id、account、url、status（active / stopped），可附 text、kind、start、thumbnail、landing |
| ad_checks | page_id、account、count、url；平台标注约数时填 reported_count 原文，count 留空 |

计划每天 08:17（韩国时间）调度 `python3 scripts/collect_search.py`，按韩国日期归档到 `data/search/`。这些公开来源无需密钥。W Concept 通过 Playwright 打开 Chrome、聚焦搜索框并读取公开榜单，本机可用 `CHROME_BINARY` 指定浏览器路径。ZIGZAG 按周报发布日期展示，BrunchStory 从包袋、珠宝、眼镜、发型各取至多三篇文章，按原文标签去重计数。部分文章请求失败但样本仍足够时，记录成功结果并标记部分更新。看板标明实际文章日期和核实篇数。单个来源失败时保留其上一份成功观测并展示失败时间。
