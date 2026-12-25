//! 실제 포트 구현을 애플리케이션에 연결하는 조립 지점(composition root).

use std::path::PathBuf;
use std::sync::Arc;

use crate::adapters::outbound::claude::source::ClaudeUsageSource;
use crate::adapters::outbound::codex::source::CodexUsageSource;
use crate::adapters::outbound::config::{FileSettingsRepository, Relay};
use crate::adapters::outbound::glm::source::GlmUsageSource;
use crate::adapters::outbound::history::FileHistoryRepository;
use crate::adapters::outbound::kiro::source::KiroUsageSource;
use crate::application::{
    AgentInfo, HistoryRepository, RegisteredAgent, SettingsApplication, UsageApplication,
};

pub(crate) struct Runtime {
    pub(crate) usage: UsageApplication,
    pub(crate) settings: SettingsApplication,
    pub(crate) settings_path: PathBuf,
    pub(crate) history: Arc<dyn HistoryRepository>,
    pub(crate) relay: Option<Relay>,
}

/// 프로덕션 어댑터는 오직 이곳에서 애플리케이션 포트에 연결한다.
pub(crate) fn production() -> anyhow::Result<Runtime> {
    let repository = FileSettingsRepository;
    let mut agents = vec![
        RegisteredAgent::new(
            AgentInfo {
                name: "claude",
                display: "Claude Code",
            },
            ClaudeUsageSource::default(),
        ),
        RegisteredAgent::new(
            AgentInfo {
                name: "codex",
                display: "Codex",
            },
            CodexUsageSource::default(),
        ),
        RegisteredAgent::new(
            AgentInfo {
                name: "glm",
                display: "GLM",
            },
            GlmUsageSource::default(),
        ),
        RegisteredAgent::new(
            AgentInfo {
                name: "kiro",
                display: "Kiro",
            },
            KiroUsageSource::default(),
        ),
    ];
    for account in repository.codex_accounts()? {
        let home = account.home_path()?;
        // shortcut: 설정에서 읽은 이름을 프로세스 수명 동안 붙잡아 둔다(계정 몇 개라 무시할 크기).
        // AgentInfo 가 &'static str 라서다. 설정을 실행 중에 다시 읽게 되면 String 으로 바꾼다.
        let display = account.display.unwrap_or_else(|| account.name.clone());
        agents.push(RegisteredAgent::new(
            AgentInfo {
                name: Box::leak(account.name.into_boxed_str()),
                display: Box::leak(display.into_boxed_str()),
            },
            CodexUsageSource::with_home(home),
        ));
    }
    // 이름이 기본 provider 나 다른 계정과 겹치면 여기서 거절된다
    let usage = UsageApplication::new(agents)?;

    let settings_path = repository.path()?;
    let relay = repository.relay()?;
    let settings = SettingsApplication::new(Arc::new(repository), usage.names());
    let history: Arc<dyn HistoryRepository> = Arc::new(FileHistoryRepository::production());

    Ok(Runtime {
        usage,
        settings,
        settings_path,
        history,
        relay,
    })
}
