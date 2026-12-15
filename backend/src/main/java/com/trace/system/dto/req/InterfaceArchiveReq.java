package com.trace.system.dto.req;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;

/**
 * 接口档案新增与修改请求对象。
 * <p>
 * 用于提交接口标识、路径、请求方法与调用关系等业务信息。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class InterfaceArchiveReq implements Serializable {

    private static final long serialVersionUID = 1L;

    /**
     * 接口标识，全局唯一且必填。
     */
    @NotBlank(message = "接口标识不能为空")
    @Size(max = 64, message = "接口标识长度不能超过64")
    private String interfaceId;

    /**
     * 接口名称，必填。
     */
    @NotBlank(message = "接口名称不能为空")
    @Size(max = 128, message = "接口名称长度不能超过128")
    private String name;

    /**
     * 接口请求路径，必填。
     */
    @NotBlank(message = "接口请求路径不能为空")
    @Size(max = 256, message = "接口请求路径长度不能超过256")
    private String path;

    /**
     * HTTP请求方法，取值参见HttpMethodEnum。
     */
    @Size(max = 16, message = "请求方法长度不能超过16")
    private String method;

    /**
     * 接口所属业务模块。
     */
    @Size(max = 64, message = "所属模块长度不能超过64")
    private String module;

    /**
     * 接口功能摘要。
     */
    @Size(max = 512, message = "接口摘要长度不能超过512")
    private String summary;

    /**
     * 接口详细规则说明。
     */
    private String detailRules;

    /**
     * 本接口依赖调用的其他接口清单。
     */
    private String calls;

    /**
     * 调用本接口的上游接口清单。
     */
    private String calledBy;

    /**
     * 接口关联的数据库表清单。
     */
    private String relatedTables;

    /**
     * 接口负责人。
     */
    @Size(max = 64, message = "负责人长度不能超过64")
    private String owner;

    /**
     * 接口状态，取值参见InterfaceStatusEnum。
     */
    @Size(max = 32, message = "接口状态长度不能超过32")
    private String status;
}
