//! 다른 네트워크에서 볼 수 있도록 최신 대시보드를 원격 relay 로 보낸다.

use std::time::Duration;

use anyhow::{Context, Result, bail};

use super::config::Relay;

const TIMEOUT: Duration = Duration::from_secs(15);

/// 이 컴퓨터 이름의 최신값을 덮어쓴다. 응답 본문은 오류에 싣지 않는다.
pub(crate) fn publish(relay: &Relay, body: &str) -> Result<()> {
    let response = agent()
        .put(format!(
            "{}/api/dashboard/{}",
            relay.url.trim_end_matches('/'),
            relay.name
        ))
        .header("Authorization", format!("Bearer {}", relay.token))
        // workers.dev 는 라이브러리 기본 User-Agent 를 막을 수 있다.
        .header(
            "User-Agent",
            concat!("agentmeter/", env!("AGENTMETER_VERSION")),
        )
        .content_type("application/json")
        .send(body)
        .context("the relay call failed")?;
    match response.status().as_u16() {
        200..=299 => Ok(()),
        401 => bail!("the relay rejected the token (HTTP 401)"),
        status => bail!("the relay returned HTTP {status}"),
    }
}

fn agent() -> &'static ureq::Agent {
    static AGENT: std::sync::OnceLock<ureq::Agent> = std::sync::OnceLock::new();
    AGENT.get_or_init(|| {
        ureq::Agent::config_builder()
            .timeout_global(Some(TIMEOUT))
            .http_status_as_error(false)
            .build()
            .new_agent()
    })
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread;

    use super::*;

    /// 요청 하나를 받아 `status` 로 답하고 받은 요청을 돌려준다.
    fn publish_to_stub(status: &str) -> (Result<()>, String) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let relay = Relay {
            name: "home".into(),
            url: format!("http://{}/", listener.local_addr().unwrap()),
            token: "secret".into(),
        };
        let reply = format!("HTTP/1.1 {status}\r\ncontent-length: 0\r\nconnection: close\r\n\r\n");
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = String::new();
            let mut buffer = [0; 1024];
            while !request.ends_with("{\"panes\":[]}") {
                let read = stream.read(&mut buffer).unwrap();
                assert_ne!(read, 0, "본문 전에 연결이 끊김: {request}");
                request.push_str(std::str::from_utf8(&buffer[..read]).unwrap());
            }
            stream.write_all(reply.as_bytes()).unwrap();
            request
        });
        let result = publish(&relay, "{\"panes\":[]}");
        (result, server.join().unwrap().to_ascii_lowercase())
    }

    #[test]
    fn puts_the_dashboard_with_the_token_and_a_named_agent() {
        let (result, request) = publish_to_stub("204 No Content");
        result.unwrap();
        assert!(
            request.starts_with("put /api/dashboard/home http/1.1"),
            "{request}"
        );
        assert!(
            request.contains("authorization: bearer secret"),
            "{request}"
        );
        assert!(request.contains("user-agent: agentmeter/"), "{request}");
    }

    #[test]
    fn a_rejected_token_is_an_error_without_the_token() {
        let (result, _) = publish_to_stub("401 Unauthorized");
        let message = format!("{:#}", result.unwrap_err());
        assert!(message.contains("HTTP 401"), "{message}");
        assert!(!message.contains("secret"), "{message}");
    }
}
