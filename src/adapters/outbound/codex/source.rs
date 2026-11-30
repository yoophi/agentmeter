//! Codex 한도 조회 진입점.
//!
//! `account/rateLimits/read` 는 호출 제한이 없고 app-server 가 값을 들고 있어
//! 매번 직접 조회해도 무리가 없다. 그래서 Claude provider와 달리 캐시 계층이 없다.

use std::path::{Path, PathBuf};

use super::{client, model};
use crate::application::FetchError;
use crate::application::{FetchPolicy, UsageSource};
use crate::domain::usage::UsageSnapshot;

/// Codex app-server를 사용하는 `UsageSource` 어댑터.
///
/// `home` 이 없으면 부모 환경의 `CODEX_HOME`(기본 `~/.codex`)을 그대로 쓴다.
#[derive(Debug, Default, Clone)]
pub struct CodexUsageSource {
    home: Option<PathBuf>,
}

impl CodexUsageSource {
    /// 설정의 `[[codex_accounts]]` 처럼 `CODEX_HOME` 이 다른 계정용.
    pub fn with_home(home: PathBuf) -> Self {
        Self { home: Some(home) }
    }
}

impl UsageSource for CodexUsageSource {
    fn fetch(&self, _policy: FetchPolicy) -> Result<UsageSnapshot, FetchError> {
        fetch(self.home.as_deref())
    }
}

pub fn fetch(home: Option<&Path>) -> Result<UsageSnapshot, FetchError> {
    // 없는 폴더를 넘기면 app-server 가 빈 CODEX_HOME 을 만들고 로그인 안 된 상태로 답한다
    if let Some(home) = home.filter(|home| !home.is_dir()) {
        return Err(FetchError::Unauthorized(format!(
            "{} does not exist. sign in with `CODEX_HOME={} codex login`",
            home.display(),
            home.display()
        )));
    }
    client::fetch(home).map(|response| {
        let mut snapshot = UsageSnapshot::live(model::to_limits(&response), chrono::Local::now());
        snapshot.reset_credits = response
            .rate_limit_reset_credits
            .as_ref()
            .map(|credits| credits.to_domain());
        snapshot
    })
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::PermissionsExt;
    use std::path::{Path, PathBuf};
    use std::process::{Command, Stdio};
    use std::sync::Mutex;

    use super::*;

    static ENV_LOCK: Mutex<()> = Mutex::new(());

    struct FakeCodex {
        root: PathBuf,
        pid_file: PathBuf,
    }

    impl FakeCodex {
        fn install() -> Self {
            let root = std::env::temp_dir().join(format!(
                "agentmeter-fake-codex-{}-{:?}",
                std::process::id(),
                std::thread::current().id()
            ));
            std::fs::create_dir_all(&root).unwrap();
            let bin = root.join("codex");
            let pid_file = root.join("pid");
            std::fs::write(
                &bin,
                r##"#!/bin/bash
echo $$ > "$CODEX_TEST_PID"
printf '%s' "${CODEX_HOME-unset}" > "$CODEX_TEST_PID.home"
case "$CODEX_TEST_MODE" in
  success)
    IFS= read -r init
    case "$init" in *'"method":"initialize"'*) ;; *) exit 9 ;; esac
    # No request may be sent until initialization succeeds.
    /bin/sleep 0.05
    if IFS= read -r -t 0.05 premature; then exit 9; fi
    printf '%s\n' '{"id":1,"result":{"codexHome":"/tmp"}}'
    IFS= read -r ready
    case "$ready" in *'"method":"initialized"'*) ;; *) exit 9 ;; esac
    IFS= read -r request
    case "$request" in *'"method":"account/rateLimits/read"'*) ;; *) exit 9 ;; esac
    printf '%s\n' '{"method":"remoteControl/status/changed","params":{}}'
    printf '%s\n' '{"id":2,"result":{"rateLimits":{"limitId":"codex","primary":{"usedPercent":50,"windowDurationMins":300,"resetsAt":1787196678}},"rateLimitResetCredits":{"availableCount":2,"credits":[{"status":"available","expiresAt":1791092168}]}}}'
    ;;
  init_error)
    IFS= read -r init
    printf '%s\n' '{"id":1,"error":{"message":"initialization rejected"}}'
    ;;
  invalid_init)
    IFS= read -r init
    printf '%s\n' '{"id":1}'
    ;;
  exit) exit 7 ;;
  timeout) sleep 5 ;;
esac
exec sleep 5
"##,
            )
            .unwrap();
            let mut permissions = std::fs::metadata(&bin).unwrap().permissions();
            permissions.set_mode(0o755);
            std::fs::set_permissions(&bin, permissions).unwrap();
            // SAFETY: ENV_LOCK serializes every mutation in this module.
            unsafe {
                std::env::set_var("CODEX_BIN", &bin);
                std::env::set_var("CODEX_TEST_PID", &pid_file);
            }
            Self { root, pid_file }
        }

        fn pid(&self) -> String {
            std::fs::read_to_string(&self.pid_file)
                .unwrap()
                .trim()
                .to_string()
        }
    }

    impl Drop for FakeCodex {
        fn drop(&mut self) {
            // SAFETY: ENV_LOCK is held for the entire fixture lifetime.
            unsafe {
                std::env::remove_var("CODEX_BIN");
                std::env::remove_var("CODEX_TEST_PID");
                std::env::remove_var("CODEX_TEST_MODE");
            }
            let _ = std::fs::remove_dir_all(&self.root);
        }
    }

    fn set_mode(mode: &str) {
        // SAFETY: caller holds ENV_LOCK.
        unsafe { std::env::set_var("CODEX_TEST_MODE", mode) };
    }

    fn process_exists(pid: &str) -> bool {
        Command::new("kill")
            .args(["-0", pid])
            .stderr(Stdio::null())
            .status()
            .is_ok_and(|status| status.success())
    }

    fn assert_fixture_exists(path: &Path) {
        assert!(path.exists(), "fake Codex should have started");
    }

    #[test]
    fn usage_source_ignores_notifications_and_cleans_up_the_child() {
        let _guard = ENV_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let fake = FakeCodex::install();
        set_mode("success");

        let snapshot = CodexUsageSource::default()
            .fetch(FetchPolicy::Fresh)
            .unwrap();
        assert_eq!(snapshot.limits[0].used_percent, 50.0);
        assert_eq!(
            snapshot.limits[0].window_duration,
            Some(chrono::TimeDelta::hours(5))
        );
        let credits = snapshot.reset_credits.unwrap();
        assert_eq!(credits.available_count, 2);
        assert_eq!(
            credits.earliest_known_expires_at.unwrap().timestamp(),
            1791092168
        );
        assert_fixture_exists(&fake.pid_file);
        assert!(!process_exists(&fake.pid()));
    }

    #[test]
    fn usage_source_reports_early_process_exit() {
        let _guard = ENV_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let _fake = FakeCodex::install();
        set_mode("exit");

        let error = CodexUsageSource::default()
            .fetch(FetchPolicy::Fresh)
            .unwrap_err();
        assert!(error.to_string().contains("exited before finishing"));
    }

    #[test]
    fn usage_source_times_out_and_cleans_up_the_child() {
        let _guard = ENV_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let fake = FakeCodex::install();
        set_mode("timeout");

        let error = CodexUsageSource::default()
            .fetch(FetchPolicy::Fresh)
            .unwrap_err();
        assert!(error.to_string().contains("did not answer within"));
        assert!(!process_exists(&fake.pid()));
    }
    #[test]
    fn initialization_failures_are_reported_and_child_is_reaped() {
        let _guard = ENV_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let fake = FakeCodex::install();
        for (mode, message) in [
            ("init_error", "initialization rejected"),
            ("invalid_init", "has no result"),
        ] {
            set_mode(mode);
            let error = CodexUsageSource::default()
                .fetch(FetchPolicy::Fresh)
                .unwrap_err();
            assert!(error.to_string().contains(message), "{error}");
            assert!(!process_exists(&fake.pid()));
        }
    }

    #[test]
    fn usage_source_passes_its_home_as_codex_home() {
        let _guard = ENV_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let fake = FakeCodex::install();
        set_mode("success");
        let home = fake.root.join("personal");
        std::fs::create_dir_all(&home).unwrap();

        CodexUsageSource::with_home(home.clone())
            .fetch(FetchPolicy::Fresh)
            .unwrap();
        let seen = std::fs::read_to_string(fake.pid_file.with_extension("home")).unwrap();
        assert_eq!(seen, home.display().to_string());
    }

    #[test]
    fn usage_source_without_home_keeps_the_inherited_environment() {
        let _guard = ENV_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let fake = FakeCodex::install();
        set_mode("success");
        let inherited = std::env::var("CODEX_HOME").unwrap_or_else(|_| "unset".into());

        CodexUsageSource::default()
            .fetch(FetchPolicy::Fresh)
            .unwrap();
        let seen = std::fs::read_to_string(fake.pid_file.with_extension("home")).unwrap();
        assert_eq!(seen, inherited);
    }

    #[test]
    fn missing_home_is_reported_without_starting_codex() {
        let _guard = ENV_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let fake = FakeCodex::install();
        set_mode("success");

        let error = CodexUsageSource::with_home(fake.root.join("missing"))
            .fetch(FetchPolicy::Fresh)
            .unwrap_err();
        assert!(matches!(error, FetchError::Unauthorized(_)), "{error}");
        assert!(!fake.pid_file.exists(), "codex must not start");
    }
}
