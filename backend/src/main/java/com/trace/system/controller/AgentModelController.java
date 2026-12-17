package com.trace.system.controller;

import com.trace.system.common.Result;
import com.trace.system.common.ResultCode;
import com.trace.system.dto.agent.AgentModelReq;
import com.trace.system.dto.agent.AgentModelResp;
import com.trace.system.dto.agent.AgentModelTestReq;
import com.trace.system.exception.BusinessException;
import com.trace.system.security.AuthContext;
import com.trace.system.service.AgentModelService;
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
import java.util.Map;

/**
 * 智能体模型配置接口：管理员维护模型与 API Key（Key 加密落库，不下发前端）。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@RestController
@RequestMapping("/api/v1/agent/models")
@RequiredArgsConstructor
@Tag(name = "智能体模型配置", description = "对话模型与 API Key 的服务端托管配置")
public class AgentModelController {

    private final AgentModelService agentModelService;

    /**
     * 启用的模型列表（所有登录用户可见，用于前端选择模型）。
     *
     * @return 启用的模型列表
     */
    @GetMapping
    @Operation(summary = "启用模型列表（登录用户）")
    public Result<List<AgentModelResp>> listEnabled() {
        return Result.success(agentModelService.listEnabled());
    }

    /**
     * 全部模型配置（管理员）。
     *
     * @return 全部模型配置
     */
    @GetMapping("/all")
    @Operation(summary = "全部模型配置（管理员）")
    public Result<List<AgentModelResp>> listAll() {
        requireAdmin();
        return Result.success(agentModelService.listAll());
    }

    /**
     * 新增模型配置（管理员）。
     *
     * @param req 配置请求
     * @return 新配置
     */
    @PostMapping
    @Operation(summary = "新增模型配置（管理员）")
    public Result<AgentModelResp> create(@RequestBody AgentModelReq req) {
        requireAdmin();
        return Result.success("模型配置已保存", agentModelService.create(req));
    }

    /**
     * 编辑模型配置（管理员；apiKey 留空表示不修改原 Key）。
     *
     * @param id  模型主键
     * @param req 配置请求
     * @return 更新后的配置
     */
    @PutMapping("/{id}")
    @Operation(summary = "编辑模型配置（管理员）")
    public Result<AgentModelResp> update(@PathVariable("id") Long id, @RequestBody AgentModelReq req) {
        requireAdmin();
        return Result.success("模型配置已更新", agentModelService.update(id, req));
    }

    /**
     * 删除模型配置（管理员）。
     *
     * @param id 模型主键
     * @return 操作结果
     */
    @DeleteMapping("/{id}")
    @Operation(summary = "删除模型配置（管理员）")
    public Result<Void> delete(@PathVariable("id") Long id) {
        requireAdmin();
        agentModelService.delete(id);
        return Result.success("模型配置已删除", null);
    }

    /**
     * 设为默认模型（管理员）。
     *
     * @param id 模型主键
     * @return 更新后的配置
     */
    @PostMapping("/{id}/default")
    @Operation(summary = "设为默认模型（管理员）")
    public Result<AgentModelResp> setDefault(@PathVariable("id") Long id) {
        requireAdmin();
        return Result.success("已设为默认模型", agentModelService.setDefault(id));
    }

    /**
     * 测试模型连接（管理员；已保存模型可只传 modelId）。
     *
     * @param req 测试请求
     * @return { ok, message }
     */
    @PostMapping("/test")
    @Operation(summary = "测试模型连接（管理员）")
    public Result<Map<String, Object>> test(@RequestBody AgentModelTestReq req) {
        requireAdmin();
        return Result.success(agentModelService.test(req));
    }

    private void requireAdmin() {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null || !user.isAdmin()) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "仅管理员可操作模型配置");
        }
    }
}
