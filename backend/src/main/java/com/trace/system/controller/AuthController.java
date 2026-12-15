package com.trace.system.controller;

import com.trace.system.common.Result;
import com.trace.system.dto.auth.LoginReq;
import com.trace.system.dto.auth.LoginResp;
import com.trace.system.dto.auth.PasswordChangeReq;
import com.trace.system.dto.auth.UserInfo;
import com.trace.system.security.AuthContext;
import com.trace.system.service.AuthService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * 登录鉴权接口：登录、当前用户、修改密码、退出。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@RestController
@RequestMapping("/api/v1/auth")
@RequiredArgsConstructor
@Tag(name = "登录鉴权", description = "登录、当前用户、修改密码")
public class AuthController {

    private final AuthService authService;

    /**
     * 服务状态（无需登录）：用于登录页展示系统是否可用。
     *
     * @return 状态信息
     */
    @GetMapping("/status")
    @Operation(summary = "服务状态（无需登录）")
    public Result<Map<String, Object>> status() {
        return Result.success(Map.of("ok", true, "service", "trace-system"));
    }

    /**
     * 登录。
     *
     * @param req 登录请求
     * @return 令牌与用户信息
     */
    @PostMapping("/login")
    @Operation(summary = "登录获取令牌")
    public Result<LoginResp> login(@RequestBody LoginReq req) {
        return Result.success("登录成功", authService.login(req));
    }

    /**
     * 当前登录用户信息。
     *
     * @return 用户信息
     */
    @GetMapping("/me")
    @Operation(summary = "当前登录用户信息")
    public Result<UserInfo> me() {
        AuthContext.AuthUser user = AuthContext.get();
        return Result.success(authService.getInfo(user.id()));
    }

    /**
     * 修改自己的密码。
     *
     * @param req 修改密码请求
     * @return 操作结果
     */
    @PutMapping("/password")
    @Operation(summary = "修改自己的密码")
    public Result<Void> changePassword(@RequestBody PasswordChangeReq req) {
        AuthContext.AuthUser user = AuthContext.get();
        authService.changePassword(user.id(), req);
        return Result.success("密码已修改", null);
    }

    /**
     * 退出登录（无状态令牌，由前端丢弃令牌即可）。
     *
     * @return 操作结果
     */
    @PostMapping("/logout")
    @Operation(summary = "退出登录")
    public Result<Void> logout() {
        return Result.success("已退出登录", null);
    }
}
