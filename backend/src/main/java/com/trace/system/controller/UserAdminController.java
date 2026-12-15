package com.trace.system.controller;

import com.trace.system.common.Result;
import com.trace.system.common.ResultCode;
import com.trace.system.dto.auth.UserCreateReq;
import com.trace.system.dto.auth.UserInfo;
import com.trace.system.dto.auth.UserUpdateReq;
import com.trace.system.exception.BusinessException;
import com.trace.system.security.AuthContext;
import com.trace.system.service.AuthService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 用户管理接口（仅管理员可操作）。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@RestController
@RequestMapping("/api/v1/users")
@RequiredArgsConstructor
@Tag(name = "用户管理", description = "管理员维护登录账号与角色")
public class UserAdminController {

    private final AuthService authService;

    /**
     * 用户列表。
     *
     * @return 全部用户
     */
    @GetMapping
    @Operation(summary = "用户列表（管理员）")
    public Result<List<UserInfo>> list() {
        requireAdmin();
        return Result.success(authService.listUsers());
    }

    /**
     * 新增用户。
     *
     * @param req 新增请求
     * @return 新用户
     */
    @PostMapping
    @Operation(summary = "新增用户（管理员）")
    public Result<UserInfo> create(@RequestBody UserCreateReq req) {
        requireAdmin();
        return Result.success("用户已创建", authService.createUser(req));
    }

    /**
     * 编辑用户（显示名 / 角色 / 状态 / 重置密码）。
     *
     * @param id  用户主键
     * @param req 编辑请求
     * @return 更新后的用户
     */
    @PutMapping("/{id}")
    @Operation(summary = "编辑用户（管理员）")
    public Result<UserInfo> update(@PathVariable("id") Long id, @RequestBody UserUpdateReq req) {
        requireAdmin();
        return Result.success("用户已更新", authService.updateUser(id, req));
    }

    /**
     * 删除用户。
     *
     * @param id 用户主键
     * @return 操作结果
     */
    @DeleteMapping("/{id}")
    @Operation(summary = "删除用户（管理员）")
    public Result<Void> delete(@PathVariable("id") Long id) {
        requireAdmin();
        authService.deleteUser(id, AuthContext.get().id());
        return Result.success("用户已删除", null);
    }

    private void requireAdmin() {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null || !user.isAdmin()) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "需要管理员权限");
        }
    }
}
