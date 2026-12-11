# 教学实训平台

模块化的课程与实训管理平台。教师把每堂课拼成一组模块（图文、图片视频、习题、互动网页），学生登录后学习、答题、玩实训游戏，教师查看进度和成绩统计。一位教师可以开多门课程，在顶部下拉框切换；课时、学生、批改和成绩统计都按课程分开。

技术栈：Next.js 15 + TypeScript + Tailwind CSS + PostgreSQL（Drizzle ORM），Docker Compose 部署。

## 本地开发

需要 Node.js 20+ 和 PostgreSQL 16。

```bash
npm install
# 新建 .env，至少填写 DATABASE_URL 和 AUTH_SECRET
npm run demo:build
npm run db:migrate
npm run db:seed:demo   # 示范课 + 30 个演示学生
npm run dev            # http://localhost:3000
```

初始教师账号由环境变量 `TEACHER_USERNAME` / `TEACHER_PASSWORD` 决定（首次登录要求改密码）；演示学生的学号和密码见 `scripts/seed.mjs` / `demo-students.mjs`。

学生账号规则：账号是学号，初始密码也是学号。学生用学号作密码登录时，学习页顶部会提醒修改密码（不强制，可点“以后再说”），改密码页不用再输当前密码。学生管理页可把单个学生或全班重置回学号。同时在其他老师课程里的学生，只有管理员能重置密码和改名。

## 测试

```bash
npm test        # 单元测试（判分、入参检查、上传路径安全等），不需要数据库，几秒跑完
npm run typecheck && npm run lint
```

改了判分、权限检查、上传相关的代码后跑一下；测试在 `tests/` 目录。

## 部署

```bash
git clone https://github.com/SaberAlterP/teaching-platform.git
cd teaching-platform
cp env.production.example .env   # 填好 DB_PASSWORD 和 AUTH_SECRET
docker compose up -d --build
docker compose exec app node scripts/seed.mjs   # 首次部署执行一次
```

更新：`git pull && docker compose up -d --build`（启动时自动执行数据库迁移）。
使用 HTTPS 反向代理时，在 `.env` 里设置 `COOKIE_SECURE=true` 和 `TRUST_PROXY=true`。

## 演示学生

`scripts/demo-students.mjs` 往当前数据库加一批随机学生（学号 `demo` 开头，密码就是学号）和作答记录，用来看成绩统计效果，可随时删干净：

```bash
docker compose exec app node scripts/demo-students.mjs [--count 40]   # 生成
docker compose exec app node scripts/demo-students.mjs --clean        # 删除
```

`scripts/demo-teachers.mjs` 往数据库加几位示例老师（账号 `demot01` 起，密码就是账号名），每人带一门课、几个课时和近 30 天的 AI 用量记录，用来看管理员的用量统计页面：

```bash
docker compose exec app node scripts/demo-teachers.mjs [--count 6]   # 生成
docker compose exec app node scripts/demo-teachers.mjs --clean       # 删除
```

管理员是叠加在老师上的身份（`users.is_admin`）：升级时最早创建的老师账号自动成为管理员，之后可在“管理 → 老师与管理员”里给其他老师开关。全站共用的 DeepSeek 密钥/模型也在管理页设置，用量按每次调用记录在 `ai_usage_log`。

## HTML 互动包

可上传单个 `.html` 文件，或包含 `index.html` 的 `.zip`。包在无 `allow-same-origin` 的沙箱 iframe 里运行，不能使用 `localStorage`。通过 `postMessage` 与平台通信：

```js
parent.postMessage({ type: "tp:score", score: 85, max: 100 }, "*"); // 上报成绩（保留最高分）
parent.postMessage({ type: "tp:complete" }, "*");                    // 标记完成
```

示例见 `demo-content/src/`。`npm run demo:build` 会把它们打包成 `demo-content/dist/` 下的单个 HTML 文件（自带 three.js，离线可用）：

- `五种运输方式-3D.html`：滚动驱动的 3D 讲解
- `物流调度小游戏.html`：2D 小游戏
- `校园快递驿站-岗位实训仿真.html`：校园驿站岗位实践的虚拟预演（源码在 `demo-content/src/station/`）。一个完整的 3D 驿站场景（五个作业区 + 门外智能快递柜），学生第一人称走动、操作 PDA/自助终端/快递柜/电子秤/打印机，跟完一个班次：岗前认识设备 → 入库 → 上架 → 出库服务 → 寄件 → 问题件 → 优化提案；按流程完整性、设备操作、业务准确率、异常处置、优化提案五个维度评分并上报平台。上传时 iframe 高度建议 700。
- `运输企业经营沙盘.html`：《智慧运输运营》3D 对抗式经营沙盘（源码在 `demo-content/src/sandtable/`，按《运输企业经营沙盘设计方案 V1.1｜双分组》实现）。主画面是广西—东盟运输走廊的立体沙盘（地形、喀斯特峰林、南宁车场、北部湾港、机场、铁路，`world3d.js`，复用 lib3d 的车辆和厂房部件），客户询价以气泡冒在城市上空，成交的货由卡车、货轮、飞机、班列沿线路实际跑完，在途事件让车停在半路等处置，交付时飘出收入，天色随开盘—报价—作业—结算从清晨走到黄昏；经营面板浮在沙盘左侧，可收起。在一家小微运输企业里，每周走“市场开盘 → 报价投标 → 作业执行 → 结算复盘”四阶段：学生自己算计费重量和变动成本，客户只回“签了／再看看／太贵了”；工序卡和单证要按业务顺序排，点错按真实岗位话术退回；政策卡、作业事件和合规事件（倒签提单、危品瞒报、超载）后果延迟显形。业务线覆盖公路整车与零担、海运整箱与拼箱、空运、铁路、多式联运，可按进度解锁或单开一个模块；支持方案A 单人独资（一人一司）和方案B 团队分工（4—6 人五岗轮换，结束页算个人成绩）。开局页的“局号”全班填同一个数，订单和事件就完全一样；勾选“教师演示模式”可看每单底价、客户上限和市场大盘表。结束时按财务 35、运营 25、合规 20、成长 20 四维评分上报平台。计费与评分逻辑在 `engine.js`，单元测试见 `tests/sandtable.test.ts`。上传时 iframe 高度建议 760。

平台内置 three.js（构建时由 `scripts/build-libs.mjs` 生成到 `public/lib/`），HTML 包里可以直接引用，不用自己打包：

```html
<script type="importmap">{"imports":{"three":"/lib/three/three.module.js","three/addons":"/lib/three/addons.js","tp3d":"/lib/tp3d/tp3d.js"}}</script>
```

`tp3d` 是平台的 3D 部件库（源码在 `lib3d/`）：货车、牵引挂车、面包车、无人配送车、叉车、全货机、集装器、平台车、托盘货、货架、输送机、笼车、人物、厂房、道路、地面分区等现成部件，以及场景外壳、分步讲解播放器、小题和自动成绩上报。用法和两个完整范例写在 AI 助手的「3D场景」「3D范例：航空货站」技能里（`src/lib/ai/skills.ts`、`src/lib/ai/template-3d*.html`）。已上线的动画都在引用它，修改时只能新增部件和参数，不要改已有函数的含义。

## AI 接口

教师在“AI 接口”页面生成密钥，交给 AI 助手后，它可以通过 `/api/ai` 读写该教师所有课程的内容（用 `?course=<课程ID>` 指定课程）（请求头 `Authorization: Bearer tpk_...`）。能新建课程、新建和修改课时、增删改模块、上传文件和 HTML 包；不能删除课时，也访问不到学生和成绩。`GET /api/ai` 返回全部接口说明。密钥只存哈希，可随时撤销。

## AI 助手（DeepSeek）

教师后台“AI 助手”页面：在“设置”里填写 DeepSeek 密钥（加密保存在服务器，默认模型 `deepseek-flash`，可更换），然后用对话让 AI 直接修改课时、出题、做 HTML 互动动画、按大纲从零建课。

- AI 通过一组工具读写该教师自己的课程（`src/lib/ai/tools.ts`）；新建的课时都是草稿；修改已开放的课时、开放课时前会弹出确认；不能删除课时，看不到学生和成绩。
- 每一步改动都记录在 `ai_changes`，对话里可以逐条撤销（14 天内）。
- HTML 动画先写在对话的草稿区，右侧实时预览；预览页会把运行报错交回服务器，AI 检查、修复后再发布到课时。
- 3D 动画用 tp3d 部件库，按「场景清单 → 搭场景 → 剧情和题目」三阶段做；预览页还会交回画面统计（零件数、部件种类、地面分区、氛围动效、步骤和题目数），`html_check` 据此报“画面太空”并给出自查清单（`src/lib/ai/scene-check.ts`）。
- “技能”是写给 AI 的规范说明（画风、出题、建课流程、3D 写法等），内置的在 `src/lib/ai/skills.ts`，教师可以在页面上修改或新增。
- 同一时间最多运行 2 个 AI 任务，其余排队；服务器重启会中断正在运行的任务，点“继续”即可接着做。
