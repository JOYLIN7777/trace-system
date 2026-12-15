package com.trace.system.controller;

import com.trace.system.common.Result;
import com.trace.system.dto.db.DbInspectReq;
import com.trace.system.dto.db.DbInspectResp;
import com.trace.system.service.DbInspectService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 数据库巡检控制器：连接项目代码配置的数据库，读取真实表清单。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@RestController
@RequestMapping("/api/v1/db")
@RequiredArgsConstructor
@Tag(name = "数据库巡检", description = "连接项目代码配置的数据库，读取真实表清单与注释")
public class DbInspectController {

    private final DbInspectService dbInspectService;

    /**
     * 读取数据库表清单（连接失败返回 ok=false 与 error，由前端回退到源码实体推断）。
     *
     * @param req 数据源信息（url / username / password / schema）
     * @return 巡检结果
     */
    @PostMapping("/inspect")
    @Operation(summary = "读取数据库表清单")
    public Result<DbInspectResp> inspect(@RequestBody DbInspectReq req) {
        return Result.success(dbInspectService.inspect(req));
    }
}
