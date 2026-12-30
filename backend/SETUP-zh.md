# 后台一次性设置（约 10 分钟，A$0）

**做完长什么样：** Pocket Backup 的 Google 账号里有一张表格“Pocket Backup jobs”，三个分页（Clients、Requests、Log）；Gmail 里多了 5 个 PB 标签；你手上有一个以 `https://script.google.com/macros/s/` 开头的网址。把这个网址发给 Claude 就算完成。

**只能在 qld.pocketbackup@gmail.com 里做。** 先确认浏览器右上角头像是这个账号，不是个人账号或 EPP 账号。

1. 打开 sheets.new，新建表格，命名为 “Pocket Backup jobs”。
2. 菜单 扩展程序 → Apps Script。删掉里面原有的代码，把仓库里 `backend/Code.gs` 的全部内容粘贴进去，保存。
3. 上方函数下拉选 `setup`，点“运行”。Google 会要求授权（表格、云盘、Gmail、定时触发），选 Pocket Backup 账号，允许。看到“未经验证的应用”时，点“高级”→“转至（不安全）”，这是你自己的脚本。
4. 右上角 部署 → 新建部署 → 类型选“Web 应用”。执行身份：**我**；谁可以访问：**任何人**。点部署，复制“Web 应用”网址。
5. 回到表格，刷新页面，菜单多出 “Pocket Backup” → “Show app links”，里面是测试电工的专属链接。
6. 把第 4 步的网址发给 Claude。

**合格检查：** 用手机打开第 5 步的链接，在 “Send us work” 提交一单带照片的测试单。5 分钟内：
- 表格 Requests 多一行
- Gmail 收到一封 `[R-1001]` 开头的邮件，带照片，标签是 `PB/1 New`
- 云盘多一个 “Pocket Backup jobs” 文件夹，里面有照片

**安全说明：** “任何人可访问”的意思是拿到网址的人能调用它，但没有电工专属链接里的密钥就看不到也提交不了任何单子。改了代码后要“管理部署 → 编辑 → 新版本”，网址不变。
