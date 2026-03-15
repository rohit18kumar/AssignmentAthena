package com.taskmgmt.task.repository;

import com.taskmgmt.task.entity.Project;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface ProjectRepository extends JpaRepository<Project, Long> {

    List<Project> findByCreatedByIdOrderByCreatedAtDesc(Long createdById);

    /**
     * Returns a paginated list of projects whose IDs are in the given list,
     * ordered newest first. Used by listByUser() so we don't load all projects
     * into memory before paginating.
     */
    @Query("SELECT p FROM Project p WHERE p.id IN :ids ORDER BY p.createdAt DESC")
    Page<Project> findByIdInOrderByCreatedAtDesc(@Param("ids") List<Long> ids, Pageable pageable);
}
