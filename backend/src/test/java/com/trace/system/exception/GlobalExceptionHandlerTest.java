package com.trace.system.exception;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.context.request.async.AsyncRequestTimeoutException;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 异步超时异常处理测试：SSE 代理超时必须返回可解析的 SSE 错误帧，而不是空 500。
 */
class GlobalExceptionHandlerTest {

    @Test
    void should_return_sse_error_frame_on_async_timeout() {
        GlobalExceptionHandler handler = new GlobalExceptionHandler();
        ResponseEntity<String> resp = handler.handleAsyncTimeout(new AsyncRequestTimeoutException());
        assertThat(resp.getStatusCode().value()).isEqualTo(200);
        assertThat(resp.getHeaders().getContentType()).isEqualTo(MediaType.TEXT_EVENT_STREAM);
        assertThat(resp.getBody()).startsWith("data: ").contains("\"error\"").contains("\"message\"");
    }
}
