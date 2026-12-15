package com.trace.system.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.trace.system.common.ResultCode;
import com.trace.system.dto.req.InterfaceArchiveQueryReq;
import com.trace.system.dto.req.InterfaceArchiveReq;
import com.trace.system.dto.resp.InterfaceArchiveResp;
import com.trace.system.entity.InterfaceArchive;
import com.trace.system.exception.BusinessException;
import com.trace.system.mapper.InterfaceArchiveMapper;
import com.trace.system.service.InterfaceArchiveService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.stream.Collectors;

/**
 * 接口档案业务服务实现类。
 * <p>
 * 基于MyBatis-Plus实现接口档案的分页检索、详情查询、接口标识唯一性校验与增删改操作。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class InterfaceArchiveServiceImpl implements InterfaceArchiveService {

    private final InterfaceArchiveMapper interfaceArchiveMapper;

    /**
     * 分页查询接口档案列表，按创建时间倒序排列。
     *
     * @param query 分页与筛选条件
     * @return 接口档案分页结果
     */
    @Override
    public IPage<InterfaceArchiveResp> pageList(InterfaceArchiveQueryReq query) {
        Page<InterfaceArchive> page = new Page<>(query.getPageNum(), query.getPageSize());
        LambdaQueryWrapper<InterfaceArchive> wrapper = new LambdaQueryWrapper<>();
        wrapper.like(StringUtils.hasText(query.getInterfaceId()), InterfaceArchive::getInterfaceId, query.getInterfaceId())
                .like(StringUtils.hasText(query.getName()), InterfaceArchive::getName, query.getName())
                .eq(StringUtils.hasText(query.getModule()), InterfaceArchive::getModule, query.getModule())
                .eq(StringUtils.hasText(query.getMethod()), InterfaceArchive::getMethod, query.getMethod())
                .eq(StringUtils.hasText(query.getStatus()), InterfaceArchive::getStatus, query.getStatus())
                .orderByDesc(InterfaceArchive::getCreateTime);
        IPage<InterfaceArchive> result = interfaceArchiveMapper.selectPage(page, wrapper);
        IPage<InterfaceArchiveResp> respPage = new Page<>(result.getCurrent(), result.getSize(), result.getTotal());
        respPage.setRecords(result.getRecords().stream()
                .map(this::toResp)
                .collect(Collectors.toList()));
        return respPage;
    }

    /**
     * 根据主键查询接口档案详情，数据不存在时抛出业务异常。
     *
     * @param id 接口档案主键
     * @return 接口档案详情
     */
    @Override
    public InterfaceArchiveResp getDetail(Long id) {
        InterfaceArchive entity = interfaceArchiveMapper.selectById(id);
        if (entity == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND);
        }
        return toResp(entity);
    }

    /**
     * 新增接口档案，写入前校验接口标识唯一性。
     *
     * @param req 接口档案新增请求
     * @return 新增记录主键
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public Long create(InterfaceArchiveReq req) {
        checkIdUnique(req.getInterfaceId(), null);
        InterfaceArchive entity = new InterfaceArchive();
        BeanUtils.copyProperties(req, entity);
        interfaceArchiveMapper.insert(entity);
        log.info("新增接口档案，id为{}，标识为{}", entity.getId(), entity.getInterfaceId());
        return entity.getId();
    }

    /**
     * 修改接口档案，校验记录存在性与接口标识唯一性。
     *
     * @param id  接口档案主键
     * @param req 接口档案修改请求
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public void update(Long id, InterfaceArchiveReq req) {
        InterfaceArchive exist = interfaceArchiveMapper.selectById(id);
        if (exist == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND);
        }
        checkIdUnique(req.getInterfaceId(), id);
        BeanUtils.copyProperties(req, exist);
        exist.setId(id);
        interfaceArchiveMapper.updateById(exist);
        log.info("修改接口档案，id为{}", id);
    }

    /**
     * 根据主键逻辑删除接口档案。
     *
     * @param id 接口档案主键
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public void delete(Long id) {
        if (interfaceArchiveMapper.selectById(id) == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND);
        }
        interfaceArchiveMapper.deleteById(id);
        log.info("删除接口档案，id为{}", id);
    }

    /**
     * 校验接口标识在未被删除的记录中唯一。
     *
     * @param interfaceId 待校验接口标识
     * @param excludeId   需要排除的主键，新增时传空
     */
    private void checkIdUnique(String interfaceId, Long excludeId) {
        LambdaQueryWrapper<InterfaceArchive> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(InterfaceArchive::getInterfaceId, interfaceId);
        if (excludeId != null) {
            wrapper.ne(InterfaceArchive::getId, excludeId);
        }
        if (interfaceArchiveMapper.selectCount(wrapper) > 0) {
            throw new BusinessException(ResultCode.DUPLICATE_CODE);
        }
    }

    /**
     * 将接口档案实体转换为响应对象。
     *
     * @param entity 接口档案实体
     * @return 接口档案响应对象
     */
    private InterfaceArchiveResp toResp(InterfaceArchive entity) {
        InterfaceArchiveResp resp = new InterfaceArchiveResp();
        BeanUtils.copyProperties(entity, resp);
        return resp;
    }
}
