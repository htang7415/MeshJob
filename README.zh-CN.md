# MeshJob

[English](README.md) | 中文

免费、数据只存在本地的 Chrome 扩展，用于美国科技岗位求职：更早发现职位、自动填写申请、跟踪进度。它不会替你提交申请，不用 AI 也能使用。

## 安装

1. 从 [最新版本](https://github.com/htang7415/MeshJob/releases/latest) 下载 ZIP，解压到一个会长期保留的文件夹。
2. 打开 `chrome://extensions`（Chrome 120 及以上），开启 **Developer mode**。
3. 点 **Load unpacked**，选择解压后的文件夹。

## 设置

1. 固定 MeshJob 图标，点击后在侧边栏打开 **Dashboard**。
2. 在 **Discover → Preferences** 设置目标职位和筛选条件。
3. 在 **Profile** 填写个人信息，在 **Documents** 上传简历 PDF，在 **Answers** 保存常用回答。

申请表里的标准声明默认不会自动确认。可在 **Profile → Answers** 开启 **Auto-confirm standard application attestations**。

## 日常使用

1. 在 **Discover** 浏览职位，打开官方招聘页面。
2. 进入申请表后打开侧边栏，点 **Autofill**。处理 **Needs you** 里的项目，检查表单，由你自己提交。
3. 提交后在侧边栏确认 **Submitted?**，之后在 **Tracker** 跟踪进度。

## 更新

MeshJob 的版本号从 0.0.1 重新开始。1.x 版的更新检查不会提示升级到 0.0.1。请按下方步骤手动更新一次，原有数据会保留。

MeshJob 文件夹里只有程序文件。你的职位、Tracker、个人资料和简历都存在 Chrome 为 MeshJob 保留的存储里（在你的 Chrome 用户资料目录下），不在这个文件夹里。替换文件夹里的文件不会影响数据。不要点 MeshJob 的 **Remove**：那会删掉它的全部数据。

1. 先备份：**Settings → Data → Download backup ZIP**。
2. 找到 MeshJob 所在的文件夹：在 `chrome://extensions` 点 MeshJob 的 **Details**，看 **Loaded from** 显示的路径。
3. 从 [最新版本](https://github.com/htang7415/MeshJob/releases/latest) 下载 ZIP 并解压，会得到一个新文件夹。
4. 打开第 2 步的旧文件夹，删掉里面的所有文件，但保留这个文件夹本身。
5. 把新文件夹里的所有文件复制到旧文件夹里。`manifest.json` 必须直接在这个文件夹里，不能再套一层文件夹。
6. 在 `chrome://extensions` 的 MeshJob 卡片上点 **Reload**。职位、Tracker 和个人资料都还在。如果有缺失，用 **Settings → Data → Import backup ZIP** 恢复刚才的备份。

可在 **Settings → About → Check for updates** 查看是否有新版本。

## 可选功能

- **Claude**：在 **Settings → Claude → Set key** 填入你自己的 API key，用于职位匹配、网络搜索和回答建议，费用由 Anthropic 直接向你收取。[详情](docs/integrations.md#claude)
- **邮件**：在 **Settings → Email → Connect email** 以只读方式连接 Gmail/Outlook，也可以通过 **Tracker → More actions → Add email** 粘贴邮件。[详情](docs/integrations.md#email)

## 隐私

MeshJob 将数据保存在 Chrome 中，无需 MeshJob 账号，也没有 MeshJob 服务器或使用统计。启用可选集成后，扩展会联系邮件服务商或 Anthropic。[隐私政策](PRIVACY.md)（英文）

## 迁移到 Chrome 网上应用店版本

1. 在旧版 MeshJob 中打开 **Settings → Data → Download backup ZIP**，下载备份。
2. 从 Chrome 网上应用店安装 MeshJob。<!-- CWS link -->
3. 在新版 MeshJob 中打开 **Settings → Data → Import backup ZIP**，恢复备份。
4. 如果使用 Claude，请重新设置 API 密钥。
5. 如果使用邮件集成，将新版 **Settings → Email** 中显示的重定向 URI 添加到你的 OAuth 客户端。Google 使用 Web 应用客户端的 **Authorized redirect URIs**，Microsoft Entra 使用 **Web** 重定向 URI。然后重新连接邮箱。
6. 确认数据恢复正常后，再移除旧的解压缩版 MeshJob。

## 更多

[使用说明](docs/usage.md)（英文） · [集成](docs/integrations.md)（英文） · [开发](docs/development.md)（英文） · [MIT 许可证](LICENSE)
