package com.trace.system.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.trace.system.dto.req.OpsRunbookQueryReq;
import com.trace.system.dto.req.OpsRunbookReq;
import com.trace.system.dto.resp.OpsRunbookResp;

/**
 * 运维手册业务服务接口。
 * <p>
 * 定义运维手册的分页查询、详情查询、新增、修改与删除能力。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
public interface OpsRunbookService {

    /**
     * 分页查询运维手册列表。
     *
     * @param query 分页与筛选条件
     * @return 运维手册分页结果
     */
    IPage<OpsRunbookResp> pageList(OpsRunbookQueryReq query);

    /**
     * 根据主键查询运维手册详情。
     *
     * @param id 运维手册主键
     * @return 运维手册详情
     */
    OpsRunbookResp getDetail(Long id);

    /**
     * 新增运维手册。
     *
     * @param req 运维手册新增请求
     * @return 新增记录主键
     */
    Long create(OpsRunbookReq req);

    /**
     * 修改运维手册。
     *
     * @param id  运维手册主键
     * @param req 运维手册修改请求
     */
    void update(Long id, OpsRunbookReq req);

    /**
     * 根据主键删除运维手册。
     *
     * @param id 运维手册主键
     */
    void delete(Long id);
}
