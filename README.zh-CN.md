# MeshJob

[English](README.md) | 中文

免费、数据只存在本地的 Chrome 扩展，用于美国科技岗位求职：更早发现职位、自动填写申请、跟踪进度。它不会替你提交申请，不用 AI 也能使用。

## 安装

MeshJob 仅通过 Chrome Web Store 分发（Chrome 120 及以上）。商店页面尚未上线。

## 设置

1. 固定 MeshJob 图标，点击后在侧边栏打开 **Dashboard**。
2. 在 **Discover → Preferences** 设置目标职位和筛选条件。
3. 在 **Profile** 填写个人信息，在 **Documents** 上传简历 PDF，在 **Answers** 保存常用回答。

申请表里的标准声明默认不会自动确认。可在 **Profile → Answers** 开启 **Auto-confirm standard application attestations**。

官方职位源新增 Positron（Rippling）、CGI（Njoyn）、FedEx 和 ElastixAI（Ashby）。Jobright 及四个 SimplifyJobs/SpeedyApply 列表已停用，手动添加的同一列表也不再运行。升级仅删除只来自这些列表、且没有用户操作记录的职位；已保存、已申请、已跟踪、手动修改、关联邮件或经官方确认的职位继续保留，可查看、导出和备份。恢复旧备份时执行同样的清理。其他自行添加的 GitHub 列表和 RSS 源仍受支持。

## 日常使用

1. 在 **Discover** 浏览职位，打开官方招聘页面。
2. 进入申请表后打开侧边栏，点 **Autofill**。处理 **Needs you** 里的项目，检查表单，由你自己提交。
3. 提交后在侧边栏确认 **Submitted?**，之后在 **Tracker** 跟踪进度。

## 更新与数据迁移

Chrome Web Store 会自动更新 MeshJob。

从旧的未打包安装迁移到商店版时，扩展 ID 可能不同，本地数据不会自动迁移。先在旧版通过 **Settings → Data → Back up** 备份（更早的版本在 **Profile → Local data**），再在商店版通过 **Settings → Data → Restore** 选择 ZIP 后自动验证并恢复。确认 Tracker、Profile 和简历完整后，再移除旧版。不要在备份前卸载旧版：卸载会删除该扩展的本地数据。

## 可选功能

- **Claude**：在 **Settings → Claude → Set key** 填入你自己的 API key，用于职位匹配和回答建议，费用由 Anthropic 直接向你收取。[详情](docs/integrations.md#claude)
- **邮件**：在 **Settings → Email → Connect email** 以只读方式连接 Gmail/Outlook，也可以通过 **Tracker → More actions → Add email** 粘贴邮件。[详情](docs/integrations.md#email)

## 隐私

MeshJob 将数据保存在 Chrome 中，无需 MeshJob 账号，也没有 MeshJob 服务器或使用统计。启用可选集成后，扩展会联系邮件服务商或 Anthropic。[隐私政策](PRIVACY.md)（英文）

## 更多

[使用说明](docs/usage.md)（英文） · [集成](docs/integrations.md)（英文） · [许可证](LICENSE)

本仓库保存 MeshJob 文档。GitHub 用于文档、[隐私政策](PRIVACY.md)和[问题反馈](https://github.com/htang7415/MeshJob/issues)。
