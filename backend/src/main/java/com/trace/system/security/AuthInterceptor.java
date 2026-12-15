package com.trace.system.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.common.Result;
import com.trace.system.common.ResultCode;
import com.trace.system.service.AuthService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.servlet.HandlerInterceptor;

import java.nio.charset.StandardCharsets;

/**
 * 登录鉴权拦截器：校验请求头 Authorization: Bearer &lt;token&gt;。
 * <p>
 * 除登录接口外，/api/** 均需携带有效令牌；未登录或令牌失效返回 HTTP 401 + 统一 JSON（code=401）。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Component
@RequiredArgsConstructor
public class AuthInterceptor implements HandlerInterceptor {

    private final AuthService authService;
    private final ObjectMapper objectMapper;

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())) {
            return true;
        }
        String header = request.getHeader("Authorization");
        String token = null;
        if (StringUtils.hasText(header) && header.regionMatches(true, 0, "Bearer ", 0, 7)) {
            token = header.substring(7).trim();
        }
        AuthContext.AuthUser user = authService.verifyToken(token);
        if (user == null) {
            response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
            response.setCharacterEncoding(StandardCharsets.UTF_8.name());
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            Result<Void> body = Result.fail(ResultCode.UNAUTHORIZED.getCode(), "未登录或登录已过期，请重新登录");
            response.getWriter().write(objectMapper.writeValueAsString(body));
            return false;
        }
        AuthContext.set(user);
        return true;
    }

    @Override
    public void afterCompletion(HttpServletRequest request, HttpServletResponse response, Object handler, Exception ex) {
        AuthContext.clear();
    }
}
