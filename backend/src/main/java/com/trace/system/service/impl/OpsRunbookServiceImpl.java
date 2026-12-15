package com.trace.system.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.trace.system.common.ResultCode;
import com.trace.system.dto.req.OpsRunbookQueryReq;
import com.trace.system.dto.req.OpsRunbookReq;
import com.trace.system.dto.resp.OpsRunbookResp;
import com.trace.system.entity.OpsRunbook;
import com.trace.system.exception.BusinessException;
import com.trace.system.mapper.OpsRunbookMapper;
import com.trace.system.service.OpsRunbookService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.stream.Collectors;

/**
 * 运维手册业务服务实现类。
 * <p>
 * 基于MyBatis-Plus实现运维手册的分页检索、详情查询与增删改操作。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class OpsRunbookServiceImpl implements OpsRunbookService {

    private final OpsRunbookMapper opsRunbookMapper;

    /**
     * 分页查询运维手册列表，按创建时间倒序排列。
     *
     * @param query 分页与筛选条件
     * @return 运维手册分页结果
     */
    @Override
    public IPage<OpsRunbookResp> pageList(OpsRunbookQueryReq query) {
        Page<OpsRunbook> page = new Page<>(query.getPageNum(), query.getPageSize());
        LambdaQueryWrapper<OpsRunbook> wrapper = new LambdaQueryWrapper<>();
        wrapper.like(StringUtils.hasText(query.getTitle()), OpsRunbook::getTitle, query.getTitle())
                .eq(StringUtils.hasText(query.getCategory()), OpsRunbook::getCategory, query.getCategory())
                .eq(StringUtils.hasText(query.getSeverity()), OpsRunbook::getSeverity, query.getSeverity())
                .orderByDesc(OpsRunbook::getCreateTime);
        IPage<OpsRunbook> result = opsRunbookMapper.selectPage(page, wrapper);
        IPage<OpsRunbookResp> respPage = new Page<>(result.getCurrent(), result.getSize(), result.getTotal());
        respPage.setRecords(result.getRecords().stream()
                .map(this::toResp)
                .collect(Collectors.toList()));
        return respPage;
    }

    /**
     * 根据主键查询运维手册详情，数据不存在时抛出业务异常。
     *
     * @param id 运维手册主键
     * @return 运维手册详情
     */
    @Override
    public OpsRunbookResp getDetail(Long id) {
        OpsRunbook entity = opsRunbookMapper.selectById(id);
        if (entity == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND);
        }
        return toResp(entity);
    }

    /**
     * 新增运维手册。
     *
     * @param req 运维手册新增请求
     * @return 新增记录主键
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public Long create(OpsRunbookReq req) {
        OpsRunbook entity = new OpsRunbook();
        BeanUtils.copyProperties(req, entity);
        opsRunbookMapper.insert(entity);
        log.info("新增运维手册，id为{}，标题为{}", entity.getId(), entity.getTitle());
        return entity.getId();
    }

    /**
     * 修改运维手册，校验记录存在性后更新。
     *
     * @param id  运维手册主键
     * @param req 运维手册修改请求
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public void update(Long id, OpsRunbookReq req) {
        OpsRunbook exist = opsRunbookMapper.selectById(id);
        if (exist == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND);
        }
        BeanUtils.copyProperties(req, exist);
        exist.setId(id);
        opsRunbookMapper.updateById(exist);
        log.info("修改运维手册，id为{}", id);
    }

    /**
     * 根据主键逻辑删除运维手册。
     *
     * @param id 运维手册主键
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public void delete(Long id) {
        if (opsRunbookMapper.selectById(id) == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND);
        }
        opsRunbookMapper.deleteById(id);
        log.info("删除运维手册，id为{}", id);
    }

    /**
     * 将运维手册实体转换为响应对象。
     *
     * @param entity 运维手册实体
     * @return 运维手册响应对象
     */
    private OpsRunbookResp toResp(OpsRunbook entity) {
        OpsRunbookResp resp = new OpsRunbookResp();
        BeanUtils.copyProperties(entity, resp);
        return resp;
    }
}
