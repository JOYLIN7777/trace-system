package com.trace.system.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.trace.system.common.ResultCode;
import com.trace.system.dto.req.ChangeRecordQueryReq;
import com.trace.system.dto.req.ChangeRecordReq;
import com.trace.system.dto.resp.ChangeRecordResp;
import com.trace.system.entity.ChangeRecord;
import com.trace.system.exception.BusinessException;
import com.trace.system.mapper.ChangeRecordMapper;
import com.trace.system.service.ChangeRecordService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.stream.Collectors;

/**
 * 变更记录业务服务实现类。
 * <p>
 * 基于MyBatis-Plus实现变更记录的分页检索、详情查询、变更编号唯一性校验与增删改操作。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ChangeRecordServiceImpl implements ChangeRecordService {

    private final ChangeRecordMapper changeRecordMapper;

    /**
     * 分页查询变更记录列表，按创建时间倒序排列。
     *
     * @param query 分页与筛选条件
     * @return 变更记录分页结果
     */
    @Override
    public IPage<ChangeRecordResp> pageList(ChangeRecordQueryReq query) {
        Page<ChangeRecord> page = new Page<>(query.getPageNum(), query.getPageSize());
        LambdaQueryWrapper<ChangeRecord> wrapper = new LambdaQueryWrapper<>();
        wrapper.like(StringUtils.hasText(query.getChangeNo()), ChangeRecord::getChangeNo, query.getChangeNo())
                .eq(StringUtils.hasText(query.getChangeType()), ChangeRecord::getChangeType, query.getChangeType())
                .eq(StringUtils.hasText(query.getStatus()), ChangeRecord::getStatus, query.getStatus())
                .eq(query.getBreaking() != null, ChangeRecord::getBreaking, query.getBreaking())
                .orderByDesc(ChangeRecord::getCreateTime);
        IPage<ChangeRecord> result = changeRecordMapper.selectPage(page, wrapper);
        IPage<ChangeRecordResp> respPage = new Page<>(result.getCurrent(), result.getSize(), result.getTotal());
        respPage.setRecords(result.getRecords().stream()
                .map(this::toResp)
                .collect(Collectors.toList()));
        return respPage;
    }

    /**
     * 根据主键查询变更记录详情，数据不存在时抛出业务异常。
     *
     * @param id 变更记录主键
     * @return 变更记录详情
     */
    @Override
    public ChangeRecordResp getDetail(Long id) {
        ChangeRecord entity = changeRecordMapper.selectById(id);
        if (entity == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND);
        }
        return toResp(entity);
    }

    /**
     * 新增变更记录，写入前校验变更编号唯一性并规范化破坏性标记。
     *
     * @param req 变更记录新增请求
     * @return 新增记录主键
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public Long create(ChangeRecordReq req) {
        checkNoUnique(req.getChangeNo(), null);
        ChangeRecord entity = new ChangeRecord();
        BeanUtils.copyProperties(req, entity);
        if (entity.getBreaking() == null) {
            entity.setBreaking(Boolean.FALSE);
        }
        changeRecordMapper.insert(entity);
        log.info("新增变更记录，id为{}，编号为{}", entity.getId(), entity.getChangeNo());
        return entity.getId();
    }

    /**
     * 修改变更记录，校验记录存在性与变更编号唯一性。
     *
     * @param id  变更记录主键
     * @param req 变更记录修改请求
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public void update(Long id, ChangeRecordReq req) {
        ChangeRecord exist = changeRecordMapper.selectById(id);
        if (exist == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND);
        }
        checkNoUnique(req.getChangeNo(), id);
        BeanUtils.copyProperties(req, exist);
        exist.setId(id);
        if (exist.getBreaking() == null) {
            exist.setBreaking(Boolean.FALSE);
        }
        changeRecordMapper.updateById(exist);
        log.info("修改变更记录，id为{}", id);
    }

    /**
     * 根据主键逻辑删除变更记录。
     *
     * @param id 变更记录主键
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public void delete(Long id) {
        if (changeRecordMapper.selectById(id) == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND);
        }
        changeRecordMapper.deleteById(id);
        log.info("删除变更记录，id为{}", id);
    }

    /**
     * 校验变更编号在未被删除的记录中唯一。
     *
     * @param changeNo  待校验变更编号
     * @param excludeId 需要排除的主键，新增时传空
     */
    private void checkNoUnique(String changeNo, Long excludeId) {
        LambdaQueryWrapper<ChangeRecord> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(ChangeRecord::getChangeNo, changeNo);
        if (excludeId != null) {
            wrapper.ne(ChangeRecord::getId, excludeId);
        }
        if (changeRecordMapper.selectCount(wrapper) > 0) {
            throw new BusinessException(ResultCode.DUPLICATE_CODE);
        }
    }

    /**
     * 将变更记录实体转换为响应对象。
     *
     * @param entity 变更记录实体
     * @return 变更记录响应对象
     */
    private ChangeRecordResp toResp(ChangeRecord entity) {
        ChangeRecordResp resp = new ChangeRecordResp();
        BeanUtils.copyProperties(entity, resp);
        return resp;
    }
}
