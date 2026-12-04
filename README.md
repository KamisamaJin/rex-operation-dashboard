# 观物 · 韩国美物内容运营工作台

面向韩国非化妆品美物、配饰与美妆工具的公开观测报告。默认观察 GENTLE MONSTER（眼镜）、J.ESTINA（珠宝）、STAND OIL（包袋）和 PICCASSO BRUSH（美妆工具）的官方 YouTube 频道。地区代表观察市场，播放量是频道公开的全球累计。发布日期和采集时间分别保存，历史不回填。

## 使用

- **观测总览**切换 7 / 30 天或选定历史观测时间。图表按发布日期统计当前样本，每日数值可展开查看。来源失败时保留最近成功的数据并显示记录。
- **竞品热词**支持关键词比较、品牌覆盖矩阵和平台话题计数。前期样本用于变化对照，受订阅源覆盖范围限制。
- **内容监测**支持关键词、平台、发布时间和播放增速排序。选入选题篮时保留该次观测，可填写开头手法和改编方向，再导出 Markdown 简报。
- **广告监控**内置两家韩国广告主核查记录及 12 条有编号的真实创意。可按主页打开韩国广告库，记录精确计数或平台约数，也接受经过核查的广告主主页、地区、素材和计数快照。按相同来源和地区比较两个时间点，区分首次发现、连续出现、本次未见和确认停投。
- **KOL 追踪**在当前标签页解析 CSV / XLSX，确认字段映射并选择工作表。对同币种、同观察窗口的已结案合作计算加权互动分与新报价。原表和排名仅保存在该标签页的 sessionStorage。
- **数据与配置**支持个人快照批量导入、数据导出、工作区切换和品牌配置。个人数据存储在本浏览器，跨设备可通过快照导出、导入。各模块可复制填好配置与观测依据的原始提示词。

## 运行与验收

使用 Node 24、Python 3.9 以上。生产页面使用静态 HTML、CSS、原生 ES 模块。Playwright 只用于开发验收。

```sh
npm ci
npm test
npm run build
python3 -m http.server 48751 --bind 127.0.0.1 --directory dist
```

另开终端执行 `npx playwright install chromium` 与 `npm run test:ui`。已有 Chrome 时可将 `CHROME_BINARY` 指向可执行文件。测试涵盖六个页面、桌面/手机/平板布局、无 JavaScript 阅读、快照导入冲突、日期对比、选题导出、多工作表导入、报价复算和错误处理。界面截图写入 `output/playwright/`。测试用数据与公开观测完全分开。

## 每日更新与发布

工作流在主分支推送、手动运行及每日韩国时间 08:17 触发。手动更新运行 `python3 scripts/refresh.py`，再重新构建。脚本校验官方频道 ID，只采集真实视频，未公开指标存为 null。Git 仓库保留公开快照。个人导入与报价表不进入发布目录。

在仓库 Settings → Pages 将 Source 设置为 GitHub Actions。工作流先采集、校验、构建并运行浏览器验收，再保存观测并发布 dist。上游采集失败时仍可发布最后的有效快照，站点标注原因，工作流报告失败以便复查。Instagram、TikTok、Meta 广告以授权数据或人工核验快照接入。

## 快照格式

JSON 可包含一份快照或快照数组。每份必须有 version（1）、带时区的 observed_at、source、region 和 posts、topics、ads 数组。可选 ad_checks 独立保存广告主在投总量。参考 data/public 中的真实文件，或从数据页下载模板。数值接受非负整数与 null；0 表示已经核实为零。通过来源、地区、观测时间去重，同键异值会拒绝整个导入批次。

| 数组 | 记录字段 |
| --- | --- |
| posts | id、platform、account、url、published_at、text、keywords，以及 views、likes、comments、saves、shares；可附 thumbnail |
| topics | keyword、platform、count、url |
| ads | id、page_id、account、url、status（active / stopped），可附 text、kind、start、thumbnail、landing |
| ad_checks | page_id、account、count、url；平台标注约数时填 reported_count 原文，count 留空 |
