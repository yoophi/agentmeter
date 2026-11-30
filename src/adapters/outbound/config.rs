//! TOML 파일로 설정 포트를 구현한다.

use std::path::PathBuf;

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};

use crate::application::{Settings, SettingsRepository};

const DIR: &str = "agentmeter";
const FILE: &str = "config.toml";

#[derive(Debug, Default, Clone, Copy)]
pub struct FileSettingsRepository;

impl FileSettingsRepository {
    pub(crate) fn path(&self) -> Result<PathBuf> {
        let base = match std::env::var_os("XDG_CONFIG_HOME") {
            Some(xdg) if !xdg.is_empty() => PathBuf::from(xdg),
            _ => {
                PathBuf::from(std::env::var_os("HOME").context("HOME is not set")?).join(".config")
            }
        };
        Ok(base.join(DIR).join(FILE))
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct StoredSettings {
    agents: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    codex_accounts: Vec<CodexAccount>,
}

/// `CODEX_HOME` 이 다른 Codex 계정. 계정마다 provider 가 하나 생긴다.
///
/// ```toml
/// [[codex_accounts]]
/// name = "codex-personal"
/// display = "Codex (personal)"
/// home = "~/.codex-personal"
/// ```
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct CodexAccount {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display: Option<String>,
    pub home: String,
}

impl CodexAccount {
    /// `~/` 로 시작하면 HOME 아래로 펼친다.
    pub(crate) fn home_path(&self) -> Result<PathBuf> {
        match self.home.strip_prefix("~/") {
            Some(rest) => {
                Ok(PathBuf::from(std::env::var_os("HOME").context("HOME is not set")?).join(rest))
            }
            None => Ok(PathBuf::from(&self.home)),
        }
    }
}

impl FileSettingsRepository {
    /// 설정 파일의 `[[codex_accounts]]`. 파일이 없으면 빈 목록.
    pub(crate) fn codex_accounts(&self) -> Result<Vec<CodexAccount>> {
        let path = self.path()?;
        Ok(read_stored(&path)?
            .map(|s| s.codex_accounts)
            .unwrap_or_default())
    }
}

fn read_stored(path: &std::path::Path) -> Result<Option<StoredSettings>> {
    let raw = match std::fs::read_to_string(path) {
        Ok(raw) => raw,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => {
            return Err(error).with_context(|| format!("could not open {}", path.display()));
        }
    };
    parse_stored(&raw)
        .map(Some)
        .with_context(|| format!("could not read {}", path.display()))
}

fn parse_stored(raw: &str) -> Result<StoredSettings> {
    let stored: StoredSettings = toml::from_str(raw).context("could not parse the TOML")?;
    for account in &stored.codex_accounts {
        let valid = !account.name.is_empty()
            && account
                .name
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        if !valid {
            anyhow::bail!(
                "codex_accounts name {:?} must use only a-z, 0-9 and -",
                account.name
            );
        }
    }
    Ok(stored)
}

impl SettingsRepository for FileSettingsRepository {
    fn load(&self) -> Result<Option<Settings>> {
        let stored = read_stored(&self.path()?)?;
        Ok(stored
            .and_then(|s| s.agents)
            .map(|agents| Settings { agents }))
    }

    fn save(&self, settings: &Settings) -> Result<()> {
        let path = self.path()?;
        if let Some(directory) = path.parent() {
            std::fs::create_dir_all(directory)
                .with_context(|| format!("could not create {}", directory.display()))?;
        }
        // agents 만 바꾸고 codex_accounts 는 남긴다
        let mut stored = read_stored(&path)?.unwrap_or_default();
        stored.agents = Some(settings.agents.clone());
        let body = toml::to_string_pretty(&stored)
            .context("could not render the configuration as TOML")?;
        std::fs::write(&path, body)
            .with_context(|| format!("could not write to {}", path.display()))?;
        Ok(())
    }
}

#[cfg(test)]
fn parse(raw: &str) -> Result<Option<Settings>> {
    Ok(parse_stored(raw)?.agents.map(|agents| Settings { agents }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_a_written_config_and_keeps_order() {
        let settings = parse("agents = [\"codex\", \"claude\"]").unwrap().unwrap();
        assert_eq!(settings.agents, vec!["codex", "claude"]);
    }

    #[test]
    fn missing_field_delegates_defaulting_to_the_application() {
        assert!(parse("").unwrap().is_none());
    }

    #[test]
    fn reads_codex_accounts_and_expands_home() {
        let stored = parse_stored(
            "agents = [\"codex-personal\"]\n[[codex_accounts]]\nname = \"codex-personal\"\nhome = \"~/.codex-personal\"\n",
        )
        .unwrap();
        let account = &stored.codex_accounts[0];
        assert_eq!(account.name, "codex-personal");
        assert_eq!(account.display, None);
        let home = account.home_path().unwrap();
        assert!(
            home.ends_with(".codex-personal") && home.is_absolute(),
            "{}",
            home.display()
        );
    }

    #[test]
    fn rejects_account_names_outside_the_allowed_characters() {
        let error =
            parse_stored("[[codex_accounts]]\nname = \"Codex Personal\"\nhome = \"/tmp\"\n")
                .unwrap_err();
        assert!(error.to_string().contains("a-z, 0-9"), "{error}");
    }

    #[test]
    fn saving_agents_keeps_codex_accounts() {
        let mut stored = parse_stored(
            "agents = [\"codex\"]\n[[codex_accounts]]\nname = \"codex-personal\"\nhome = \"/tmp\"\n",
        )
        .unwrap();
        stored.agents = Some(vec!["codex".into(), "codex-personal".into()]);
        let again = parse_stored(&toml::to_string_pretty(&stored).unwrap()).unwrap();
        assert_eq!(again.codex_accounts, stored.codex_accounts);
        assert_eq!(again.agents.unwrap().len(), 2);
    }

    #[test]
    fn path_follows_xdg_shape() {
        let path = FileSettingsRepository.path().unwrap();
        assert!(
            path.ends_with("agentmeter/config.toml"),
            "{}",
            path.display()
        );
    }
}
